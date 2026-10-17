//! The invented offline model, with no I/O and no hardware correspondence.
use crate::json::{self, num, object, string, Value};

#[derive(Clone, Debug)]
pub struct InputError {
    pub code: String,
    pub path: String,
}
fn err(code: &str, path: &str) -> InputError {
    InputError {
        code: code.into(),
        path: path.into(),
    }
}
fn protocol(ok: bool, path: &str) -> Result<(), InputError> {
    if ok {
        Ok(())
    } else {
        Err(err("INVALID_PROTOCOL", path))
    }
}
fn exact(v: &Value, keys: &[&str], path: &str) -> Result<(), InputError> {
    protocol(
        matches!(v,Value::Object(items) if items.len()==keys.len() && keys.iter().all(|k|v.get(k).is_some())),
        path,
    )
}
fn id(v: &Value, path: &str) -> Result<(), InputError> {
    protocol(
        v.as_str()
            .map(|s| {
                let b = s.as_bytes();
                !b.is_empty()
                    && b.len() <= 32
                    && b[0].is_ascii_alphabetic()
                    && b.iter()
                        .all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-')
            })
            .unwrap_or(false),
        path,
    )
}
fn integer(v: &Value, min: u64, max: u64, path: &str) -> Result<(), InputError> {
    protocol(
        v.as_u64().map(|n| n >= min && n <= max).unwrap_or(false),
        path,
    )
}
fn get<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).expect("validated field")
}
fn n(v: &Value, k: &str) -> u64 {
    get(v, k).as_u64().expect("validated integer")
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    get(v, k).as_str().expect("validated string")
}
fn arr(v: &Value, k: &str) -> Vec<Value> {
    get(v, k).as_array().expect("validated array").clone()
}
fn field(path: &str, k: &str) -> String {
    format!("{path}.{k}")
}

pub fn parse_trace(raw: &str) -> Result<Value, InputError> {
    if raw.len() > 65536 || raw.encode_utf16().count() > 65536 {
        return Err(err("INPUT_LIMIT", "$"));
    }
    let v = json::parse_model(raw).map_err(|_| err("INVALID_JSON", "$"))?;
    exact(&v, &["schema", "traceId", "provenance", "commands"], "$")?;
    protocol(
        get(&v, "schema").as_str() == Some("microgauge-simulated-interface/1"),
        "$.schema",
    )?;
    id(get(&v, "traceId"), "$.traceId")?;
    let p = get(&v, "provenance");
    exact(p, &["kind", "generator", "assertion"], "$.provenance")?;
    protocol(
        get(p, "kind").as_str() == Some("synthetic"),
        "$.provenance.kind",
    )?;
    id(get(p, "generator"), "$.provenance.generator")?;
    protocol(
        get(p, "assertion").as_str() == Some("invented-command-sequence"),
        "$.provenance.assertion",
    )?;
    protocol(
        matches!(get(&v,"commands"),Value::Array(a) if a.len()<=128),
        "$.commands",
    )?;
    for (i, c) in get(&v, "commands").as_array().unwrap().iter().enumerate() {
        let path = format!("$.commands[{i}]");
        protocol(matches!(c, Value::Object(_)), &path)?;
        let op = c.get("op").and_then(Value::as_str).unwrap_or("");
        let keys: &[&str] = match op {
            "allocate" => &["op", "tick", "bufferId", "size"],
            "write" => &["op", "tick", "bufferId", "offset", "bytes"],
            "enqueue" => &[
                "op",
                "tick",
                "jobId",
                "sourceId",
                "destinationId",
                "sourceOffset",
                "destinationOffset",
                "length",
            ],
            "complete" => &["op", "tick", "jobId"],
            "reset" => &["op", "tick"],
            _ => return Err(err("INVALID_PROTOCOL", &field(&path, "op"))),
        };
        exact(c, keys, &path)?;
        integer(get(c, "tick"), 0, 1_000_000_000, &field(&path, "tick"))?;
        for k in ["bufferId", "jobId", "sourceId", "destinationId"] {
            if let Some(v) = c.get(k) {
                id(v, &field(&path, k))?;
            }
        }
        for k in ["size", "length"] {
            if let Some(v) = c.get(k) {
                integer(v, 1, 64, &field(&path, k))?;
            }
        }
        for k in ["offset", "sourceOffset", "destinationOffset"] {
            if let Some(v) = c.get(k) {
                integer(v, 0, 64, &field(&path, k))?;
            }
        }
        if op == "write" {
            let b = get(c, "bytes");
            protocol(
                matches!(b,Value::Array(a) if !a.is_empty()&&a.len()<=64),
                &field(&path, "bytes"),
            )?;
            for (j, v) in b.as_array().unwrap().iter().enumerate() {
                integer(v, 0, 255, &format!("{path}.bytes[{j}]"))?;
            }
        }
    }
    Ok(v)
}

#[derive(Clone)]
struct Buffer {
    id: String,
    bytes: Vec<u8>,
}
#[derive(Clone)]
struct Job {
    id: String,
    source: String,
    destination: String,
    source_offset: usize,
    destination_offset: usize,
    length: usize,
    submitted: u64,
    bytes: Vec<u8>,
}
#[derive(Clone, Default)]
struct State {
    epoch: u64,
    tick: u64,
    buffers: Vec<Buffer>,
    queue: Vec<Job>,
    used: Vec<String>,
}
fn bytes(b: &[u8]) -> Value {
    Value::Array(b.iter().map(|x| num(*x as u64)).collect())
}
impl State {
    fn allocated(&self) -> usize {
        self.buffers.iter().map(|b| b.bytes.len()).sum()
    }
    fn buffer(&self, id: &str) -> Option<usize> {
        self.buffers.iter().position(|b| b.id == id)
    }
    fn value(&self) -> Value {
        object(vec![
            ("epoch", num(self.epoch)),
            ("tick", num(self.tick)),
            (
                "buffers",
                Value::Array(
                    self.buffers
                        .iter()
                        .map(|b| {
                            object(vec![
                                ("bufferId", string(&b.id)),
                                ("bytes", bytes(&b.bytes)),
                            ])
                        })
                        .collect(),
                ),
            ),
            (
                "queue",
                Value::Array(
                    self.queue
                        .iter()
                        .map(|j| {
                            object(vec![
                                ("jobId", string(&j.id)),
                                ("sourceId", string(&j.source)),
                                ("destinationId", string(&j.destination)),
                                ("sourceOffset", num(j.source_offset as u64)),
                                ("destinationOffset", num(j.destination_offset as u64)),
                                ("length", num(j.length as u64)),
                                ("submittedTick", num(j.submitted)),
                                ("bytes", bytes(&j.bytes)),
                            ])
                        })
                        .collect(),
                ),
            ),
            (
                "usedJobIds",
                Value::Array(self.used.iter().map(|x| string(x)).collect()),
            ),
        ])
    }
    fn transition(&mut self, c: &Value) -> Result<Value, &'static str> {
        let tick = n(c, "tick");
        if tick < self.tick {
            return Err("TICK_REGRESSION");
        }
        let effects = match s(c, "op") {
            "allocate" => {
                let id = s(c, "bufferId");
                let size = n(c, "size") as usize;
                if self.buffer(id).is_some() {
                    return Err("BUFFER_EXISTS");
                }
                if self.buffers.len() >= 8 {
                    return Err("BUFFER_COUNT_LIMIT");
                }
                if self.allocated() + size > 256 {
                    return Err("BUFFER_BYTES_LIMIT");
                }
                self.buffers.push(Buffer {
                    id: id.into(),
                    bytes: vec![0; size],
                });
                self.buffers.sort_by(|a, b| a.id.cmp(&b.id));
                object(vec![("allocatedBytes", num(size as u64))])
            }
            "write" => {
                let idx = self.buffer(s(c, "bufferId")).ok_or("BUFFER_UNKNOWN")?;
                let off = n(c, "offset") as usize;
                let b = arr(c, "bytes");
                if off + b.len() > self.buffers[idx].bytes.len() {
                    return Err("WRITE_OUT_OF_RANGE");
                }
                for (i, v) in b.iter().enumerate() {
                    self.buffers[idx].bytes[off + i] = v.as_u64().unwrap() as u8;
                }
                object(vec![("writtenBytes", num(b.len() as u64))])
            }
            "enqueue" => {
                let id = s(c, "jobId");
                if self.used.iter().any(|x| x == id) {
                    return Err("JOB_ID_REUSED");
                }
                let src = self.buffer(s(c, "sourceId")).ok_or("SOURCE_UNKNOWN")?;
                let dst = self
                    .buffer(s(c, "destinationId"))
                    .ok_or("DESTINATION_UNKNOWN")?;
                let so = n(c, "sourceOffset") as usize;
                let dest = n(c, "destinationOffset") as usize;
                let len = n(c, "length") as usize;
                if so + len > self.buffers[src].bytes.len() {
                    return Err("SOURCE_OUT_OF_RANGE");
                }
                if dest + len > self.buffers[dst].bytes.len() {
                    return Err("DESTINATION_OUT_OF_RANGE");
                }
                if self.queue.len() >= 16 {
                    return Err("QUEUE_LIMIT");
                }
                self.queue.push(Job {
                    id: id.into(),
                    source: s(c, "sourceId").into(),
                    destination: s(c, "destinationId").into(),
                    source_offset: so,
                    destination_offset: dest,
                    length: len,
                    submitted: tick,
                    bytes: self.buffers[src].bytes[so..so + len].to_vec(),
                });
                self.used.push(id.into());
                self.used.sort();
                object(vec![("snapshotBytes", num(len as u64))])
            }
            "complete" => {
                let id = s(c, "jobId");
                let idx = self.queue.iter().position(|j| j.id == id).ok_or(
                    if self.used.iter().any(|x| x == id) {
                        "JOB_ALREADY_COMPLETED"
                    } else {
                        "JOB_UNKNOWN"
                    },
                )?;
                if idx != 0 {
                    return Err("COMPLETION_OUT_OF_ORDER");
                }
                let j = self.queue.remove(0);
                let dst = self
                    .buffer(&j.destination)
                    .expect("queued destination invariant");
                self.buffers[dst].bytes[j.destination_offset..j.destination_offset + j.length]
                    .copy_from_slice(&j.bytes);
                object(vec![
                    ("copiedBytes", num(j.length as u64)),
                    ("queueLatencyTicks", num(tick - j.submitted)),
                ])
            }
            "reset" => {
                let e = object(vec![
                    (
                        "cancelledJobIds",
                        Value::Array(self.queue.iter().map(|j| string(&j.id)).collect()),
                    ),
                    ("releasedBytes", num(self.allocated() as u64)),
                ]);
                self.epoch += 1;
                self.buffers.clear();
                self.queue.clear();
                self.used.clear();
                e
            }
            _ => panic!("validated operation invariant"),
        };
        self.tick = tick;
        Ok(effects)
    }
    fn valid(&self) -> bool {
        self.buffers.len() <= 8
            && self.allocated() <= 256
            && self.queue.len() <= 16
            && self.buffers.iter().all(|b| b.bytes.len() <= 64)
            && self.queue.iter().all(|j| {
                j.length == j.bytes.len()
                    && j.bytes.len() <= 64
                    && self.used.contains(&j.id)
                    && self
                        .buffer(&j.destination)
                        .map(|i| j.destination_offset + j.length <= self.buffers[i].bytes.len())
                        .unwrap_or(false)
            })
    }
}
#[derive(Default)]
struct Stats {
    commands: u64,
    accepted: u64,
    refused: u64,
    allocated: u64,
    peak_allocated: u64,
    final_allocated: u64,
    written: u64,
    copied: u64,
    enqueued: u64,
    completed: u64,
    cancelled: u64,
    peak_queue: u64,
    final_queue: u64,
    resets: u64,
    span: u64,
    latency_count: u64,
    latency_sum: u64,
    latency_min: Option<u64>,
    latency_max: Option<u64>,
}
impl Stats {
    fn value(&self) -> Value {
        object(vec![
            ("basis", string("software-model-and-supplied-logical-ticks")),
            ("tickUnit", string("logical-tick")),
            ("commands", num(self.commands)),
            ("accepted", num(self.accepted)),
            ("refused", num(self.refused)),
            ("allocatedBytes", num(self.allocated)),
            ("peakAllocatedBytes", num(self.peak_allocated)),
            ("finalAllocatedBytes", num(self.final_allocated)),
            ("writtenBytes", num(self.written)),
            ("copiedBytes", num(self.copied)),
            ("enqueuedJobs", num(self.enqueued)),
            ("completedJobs", num(self.completed)),
            ("cancelledJobs", num(self.cancelled)),
            ("peakQueueDepth", num(self.peak_queue)),
            ("finalQueueDepth", num(self.final_queue)),
            ("resets", num(self.resets)),
            ("acceptedTickSpan", num(self.span)),
            (
                "completionLatencyTicks",
                object(vec![
                    ("count", num(self.latency_count)),
                    ("sum", num(self.latency_sum)),
                    ("min", self.latency_min.map(num).unwrap_or(Value::Null)),
                    ("max", self.latency_max.map(num).unwrap_or(Value::Null)),
                ]),
            ),
        ])
    }
    fn accepted(&mut self, state: &State, c: &Value, e: &Value) {
        self.accepted += 1;
        match s(c, "op") {
            "allocate" => self.allocated += n(e, "allocatedBytes"),
            "write" => self.written += n(e, "writtenBytes"),
            "enqueue" => self.enqueued += 1,
            "complete" => {
                self.completed += 1;
                self.copied += n(e, "copiedBytes");
                let l = n(e, "queueLatencyTicks");
                self.latency_count += 1;
                self.latency_sum += l;
                self.latency_min = Some(self.latency_min.map(|x| x.min(l)).unwrap_or(l));
                self.latency_max = Some(self.latency_max.map(|x| x.max(l)).unwrap_or(l));
            }
            "reset" => {
                self.resets += 1;
                self.cancelled += arr(e, "cancelledJobIds").len() as u64;
            }
            _ => {}
        }
        self.final_allocated = state.allocated() as u64;
        self.peak_allocated = self.peak_allocated.max(self.final_allocated);
        self.final_queue = state.queue.len() as u64;
        self.peak_queue = self.peak_queue.max(self.final_queue);
    }
}
pub fn inspect(raw: &str) -> Value {
    let doc = match parse_trace(raw) {
        Ok(v) => v,
        Err(e) => {
            return object(vec![
                ("classification", string("expected-parser-rejection")),
                (
                    "signatures",
                    Value::Array(vec![string(&format!("parser:{}:{}", e.code, e.path))]),
                ),
                (
                    "error",
                    object(vec![("code", string(&e.code)), ("path", string(&e.path))]),
                ),
                ("analysis", Value::Null),
            ])
        }
    };
    let commands = arr(&doc, "commands");
    let mut state = State::default();
    let initial = state.value();
    let mut stats = Stats {
        commands: commands.len() as u64,
        ..Stats::default()
    };
    let mut events = Vec::new();
    let mut signatures = Vec::<String>::new();
    let mut failures = Vec::<String>::new();
    let mut first = None;
    for (index, c) in commands.iter().enumerate() {
        let before = state.value();
        let transition = state.transition(c);
        let (reason, effects, accepted) = match transition {
            Ok(e) => {
                let tick = n(c, "tick");
                let f = *first.get_or_insert(tick);
                stats.accepted(&state, c, &e);
                stats.span = tick - f;
                (Value::Null, e, true)
            }
            Err(reason) => {
                stats.refused += 1;
                let signature = format!("refusal:{reason}");
                if !signatures.contains(&signature) {
                    signatures.push(signature);
                }
                if before != state.value() && !failures.contains(&"invariant:ATOMIC_REFUSAL".into())
                {
                    failures.push("invariant:ATOMIC_REFUSAL".into());
                }
                (string(reason), Value::Null, false)
            }
        };
        if !state.valid() && !failures.contains(&"invariant:STATE_CAPS".into()) {
            failures.push("invariant:STATE_CAPS".into());
        }
        events.push(object(vec![
            ("index", num(index as u64)),
            ("command", c.clone()),
            (
                "outcome",
                string(if accepted { "accepted" } else { "refused" }),
            ),
            (
                "classification",
                string(if accepted {
                    "synthetic-transition"
                } else {
                    "semantic-model-refusal"
                }),
            ),
            ("reasonCode", reason),
            ("effects", effects),
            ("afterState", state.value()),
        ]));
    }
    let classification = if !failures.is_empty() {
        signatures = failures;
        "invariant-failure"
    } else if stats.refused > 0 {
        "expected-model-refusal"
    } else {
        "accepted"
    };
    object(vec![
        ("classification", string(classification)),
        (
            "signatures",
            Value::Array(signatures.iter().map(|x| string(x)).collect()),
        ),
        ("error", Value::Null),
        (
            "analysis",
            object(vec![
                ("initialState", initial),
                ("finalState", state.value()),
                ("events", Value::Array(events)),
                ("measurements", stats.value()),
            ]),
        ),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    fn trace(c: &str) -> String {
        format!(
            r#"{{"schema":"microgauge-simulated-interface/1","traceId":"test","provenance":{{"kind":"synthetic","generator":"test","assertion":"invented-command-sequence"}},"commands":[{c}]}}"#
        )
    }
    #[test]
    fn empty() {
        let r = inspect(&trace(""));
        assert_eq!(s(&r, "classification"), "accepted");
    }
    #[test]
    fn refusal_atomic() {
        let r = inspect(&trace(r#"{"op":"complete","tick":1,"jobId":"no"}"#));
        let a = get(&r, "analysis");
        assert_eq!(get(a, "initialState"), get(a, "finalState"));
        assert_eq!(s(&r, "classification"), "expected-model-refusal");
    }
    #[test]
    fn strict_domains() {
        for tick in ["-0", "1.5", "1e999", "1000000001"] {
            assert!(parse_trace(&trace(&format!(r#"{{"op":"reset","tick":{tick}}}"#))).is_err());
        }
        assert!(parse_trace(&trace(r#"{"op":"reset","tick":1e2}"#)).is_ok());
    }
    #[test]
    fn snapshot_and_reset() {
        let raw = trace(
            r#"{"op":"allocate","tick":0,"bufferId":"b","size":2},{"op":"write","tick":1,"bufferId":"b","offset":0,"bytes":[7,8]},{"op":"enqueue","tick":2,"jobId":"j","sourceId":"b","destinationId":"b","sourceOffset":0,"destinationOffset":0,"length":2},{"op":"write","tick":3,"bufferId":"b","offset":0,"bytes":[9,9]},{"op":"complete","tick":5,"jobId":"j"}"#,
        );
        let r = inspect(&raw);
        let a = get(&r, "analysis");
        let final_state = get(a, "finalState");
        assert_eq!(
            get(&arr(final_state, "buffers")[0], "bytes"),
            &bytes(&[7, 8])
        );
        assert_eq!(
            n(get(get(a, "measurements"), "completionLatencyTicks"), "sum"),
            3
        );
    }
    #[test]
    fn all_refusal_reasons_and_atomicity() {
        fn command(raw: &str) -> Value {
            json::parse(raw).unwrap()
        }
        fn apply(st: &mut State, raw: &str) {
            assert!(st.transition(&command(raw)).is_ok());
        }
        fn refused(st: &mut State, raw: &str, reason: &str) {
            let before = st.value();
            assert_eq!(st.transition(&command(raw)), Err(reason));
            assert_eq!(st.value(), before);
        }
        let mut st = State::default();
        refused(
            &mut st,
            r#"{"op":"write","tick":0,"bufferId":"b","offset":0,"bytes":[1]}"#,
            "BUFFER_UNKNOWN",
        );
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":0,"jobId":"j","sourceId":"b","destinationId":"c","sourceOffset":0,"destinationOffset":0,"length":1}"#,
            "SOURCE_UNKNOWN",
        );
        apply(
            &mut st,
            r#"{"op":"allocate","tick":2,"bufferId":"b","size":2}"#,
        );
        refused(
            &mut st,
            r#"{"op":"allocate","tick":1,"bufferId":"b","size":2}"#,
            "TICK_REGRESSION",
        );
        refused(
            &mut st,
            r#"{"op":"allocate","tick":2,"bufferId":"b","size":2}"#,
            "BUFFER_EXISTS",
        );
        refused(
            &mut st,
            r#"{"op":"write","tick":2,"bufferId":"b","offset":2,"bytes":[1]}"#,
            "WRITE_OUT_OF_RANGE",
        );
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":2,"jobId":"j","sourceId":"b","destinationId":"c","sourceOffset":0,"destinationOffset":0,"length":1}"#,
            "DESTINATION_UNKNOWN",
        );
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":2,"jobId":"j","sourceId":"b","destinationId":"b","sourceOffset":2,"destinationOffset":0,"length":1}"#,
            "SOURCE_OUT_OF_RANGE",
        );
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":2,"jobId":"j","sourceId":"b","destinationId":"b","sourceOffset":0,"destinationOffset":2,"length":1}"#,
            "DESTINATION_OUT_OF_RANGE",
        );
        for i in 0..16 {
            apply(
                &mut st,
                &format!(
                    r#"{{"op":"enqueue","tick":2,"jobId":"j{i}","sourceId":"b","destinationId":"b","sourceOffset":0,"destinationOffset":0,"length":1}}"#
                ),
            );
        }
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":2,"jobId":"j0","sourceId":"missing","destinationId":"b","sourceOffset":0,"destinationOffset":0,"length":1}"#,
            "JOB_ID_REUSED",
        );
        refused(
            &mut st,
            r#"{"op":"enqueue","tick":2,"jobId":"j16","sourceId":"b","destinationId":"b","sourceOffset":0,"destinationOffset":0,"length":1}"#,
            "QUEUE_LIMIT",
        );
        refused(
            &mut st,
            r#"{"op":"complete","tick":2,"jobId":"missing"}"#,
            "JOB_UNKNOWN",
        );
        refused(
            &mut st,
            r#"{"op":"complete","tick":2,"jobId":"j1"}"#,
            "COMPLETION_OUT_OF_ORDER",
        );
        apply(&mut st, r#"{"op":"complete","tick":2,"jobId":"j0"}"#);
        refused(
            &mut st,
            r#"{"op":"complete","tick":2,"jobId":"j0"}"#,
            "JOB_ALREADY_COMPLETED",
        );
        let reset = st
            .transition(&command(r#"{"op":"reset","tick":2}"#))
            .unwrap();
        assert_eq!(arr(&reset, "cancelledJobIds").len(), 15);
        assert_eq!(st.epoch, 1);
        assert!(st.used.is_empty());
        refused(
            &mut st,
            r#"{"op":"complete","tick":2,"jobId":"j0"}"#,
            "JOB_UNKNOWN",
        );
        for i in 0..8 {
            apply(
                &mut st,
                &format!(r#"{{"op":"allocate","tick":2,"bufferId":"b{i}","size":1}}"#),
            );
        }
        refused(
            &mut st,
            r#"{"op":"allocate","tick":2,"bufferId":"b8","size":1}"#,
            "BUFFER_COUNT_LIMIT",
        );
        apply(&mut st, r#"{"op":"reset","tick":3}"#);
        for i in 0..4 {
            apply(
                &mut st,
                &format!(r#"{{"op":"allocate","tick":3,"bufferId":"b{i}","size":64}}"#),
            );
        }
        refused(
            &mut st,
            r#"{"op":"allocate","tick":3,"bufferId":"b4","size":1}"#,
            "BUFFER_BYTES_LIMIT",
        );
    }
}
