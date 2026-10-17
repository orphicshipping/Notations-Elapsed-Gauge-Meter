//! Optional bounded stdin/stdout-only synthetic kernel. No GPU APIs.
#![forbid(unsafe_code)]
mod harness;
mod json;
mod model;
use json::{num, object, string, Value};
use std::io::{self, Read, Write};
const MODEL: &str = "9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5";
const MAX_REQUEST: usize = 1_048_576;
const MAX_RESPONSE: usize = 67_108_864;
fn limits() -> Value {
    object(vec![
        ("maxRequestBytes", num(MAX_REQUEST as u64)),
        ("maxResponseBytes", num(MAX_RESPONSE as u64)),
        ("maxTraceBytes", num(65536)),
        ("maxSteps", num(128)),
        ("maxCases", num(128)),
        ("maxCaseSteps", num(4096)),
        ("maxOracleCalls", num(512)),
        ("maxOracleCommandWork", num(65536)),
    ])
}
fn response(operation: Value, seed: Value, outcome: &str, result: Value, error: Value) -> Value {
    object(vec![
        ("schema", string("microgauge-native-response/1")),
        ("modelRevision", string(MODEL)),
        ("operation", operation),
        ("seed", seed),
        ("limits", limits()),
        ("outcome", string(outcome)),
        ("result", result),
        ("error", error),
    ])
}
fn error(code: &str, path: &str) -> Value {
    object(vec![("code", string(code)), ("path", string(path))])
}
fn failure(code: &str, path: &str) -> (Value, i32) {
    (
        response(
            Value::Null,
            Value::Null,
            "input-error",
            Value::Null,
            error(code, path),
        ),
        2,
    )
}
fn exact(v: &Value, keys: &[&str]) -> bool {
    matches!(v,Value::Object(a) if a.len()==keys.len()&&keys.iter().all(|k|v.get(k).is_some()))
}
fn field<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).expect("validated field")
}
fn integer(v: &Value, min: u64, max: u64) -> Option<u64> {
    v.as_u64().filter(|n| *n >= min && *n <= max)
}
fn text_input(input: &Value) -> Option<&str> {
    field(input, "rawText")
        .as_str()
        .filter(|s| s.len() <= 65536 && s.encode_utf16().count() <= 65536)
}
fn process(raw: &str) -> (Value, i32) {
    let req = match json::parse(raw) {
        Ok(v) => v,
        Err(_) => return failure("INVALID_JSON", "$"),
    };
    if !exact(
        &req,
        &[
            "schema",
            "modelRevision",
            "operation",
            "seed",
            "limits",
            "input",
        ],
    ) {
        return failure("INVALID_REQUEST", "$");
    }
    if field(&req, "schema").as_str() != Some("microgauge-native-request/1") {
        return failure("INVALID_REQUEST", "$.schema");
    }
    if field(&req, "modelRevision").as_str() != Some(MODEL) {
        return failure("INVALID_REQUEST", "$.modelRevision");
    }
    let expected = limits();
    let actual = field(&req, "limits");
    let valid_limits = if let Value::Object(items) = &expected {
        exact(
            actual,
            &items.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(),
        ) && items.iter().all(|(k, v)| actual.get(k) == Some(v))
    } else {
        false
    };
    if !valid_limits {
        return failure("INVALID_REQUEST", "$.limits");
    }
    let seed = match integer(field(&req, "seed"), 0, u32::MAX as u64) {
        Some(n) => n as u32,
        None => return failure("INVALID_REQUEST", "$.seed"),
    };
    let op = field(&req, "operation").as_str().unwrap_or("");
    let input = field(&req, "input");
    let result = match op {
        "analyze" => {
            if !exact(input, &["rawText"]) {
                return failure("INVALID_REQUEST", "$.input");
            }
            let raw = match text_input(input) {
                Some(s) => s,
                None => return failure("INVALID_REQUEST", "$.input.rawText"),
            };
            model::inspect(raw)
        }
        "generate" => {
            if !exact(input, &["steps", "scenario"]) {
                return failure("INVALID_REQUEST", "$.input");
            }
            let steps = match integer(field(input, "steps"), 1, 128) {
                Some(n) => n as usize,
                None => return failure("INVALID_REQUEST", "$.input.steps"),
            };
            let scenario = field(input, "scenario").as_str().unwrap_or("");
            if !["valid", "mixed", "refusal"].contains(&scenario) {
                return failure("INVALID_REQUEST", "$.input.scenario");
            }
            let raw = harness::generate(seed, steps, scenario);
            object(vec![
                ("rawText", string(&raw)),
                ("inspection", model::inspect(&raw)),
            ])
        }
        "fuzz" => {
            if !exact(input, &["cases", "steps"]) {
                return failure("INVALID_REQUEST", "$.input");
            }
            let cases = match integer(field(input, "cases"), 1, 128) {
                Some(n) => n as usize,
                None => return failure("INVALID_REQUEST", "$.input.cases"),
            };
            let steps = match integer(field(input, "steps"), 1, 128) {
                Some(n) => n as usize,
                None => return failure("INVALID_REQUEST", "$.input.steps"),
            };
            if cases * steps > 4096 {
                return failure("INVALID_REQUEST", "$.input");
            }
            harness::run_fuzz(seed, cases, steps)
        }
        "minimize" => {
            if !exact(input, &["rawText", "target", "maxOracleCalls"]) {
                return failure("INVALID_REQUEST", "$.input");
            }
            let raw = match text_input(input) {
                Some(s) => s,
                None => return failure("INVALID_REQUEST", "$.input.rawText"),
            };
            let target = field(input, "target").as_str().unwrap_or("");
            if target.encode_utf16().count() > 2048
                || !["refusal:", "parser:", "unexpected:", "invariant:"]
                    .iter()
                    .any(|p| target.starts_with(p))
            {
                return failure("INVALID_REQUEST", "$.input.target");
            }
            let calls = match integer(field(input, "maxOracleCalls"), 1, 512) {
                Some(n) => n as usize,
                None => return failure("INVALID_REQUEST", "$.input.maxOracleCalls"),
            };
            match harness::minimize(raw, target, calls) {
                Ok(v) => v,
                Err(_) => return failure("INVALID_REQUEST", "$.input"),
            }
        }
        _ => return failure("INVALID_REQUEST", "$.operation"),
    };
    (
        response(string(op), num(seed as u64), "ok", result, Value::Null),
        0,
    )
}
fn main() {
    // Suppress the standard panic diagnostic: the protocol contains no unbounded text.
    std::panic::set_hook(Box::new(|_| {}));
    let mut raw = Vec::new();
    let input = io::stdin()
        .lock()
        .take((MAX_REQUEST + 1) as u64)
        .read_to_end(&mut raw);
    let (answer, mut status) = if input.is_err() {
        (
            response(
                Value::Null,
                Value::Null,
                "model-fault",
                Value::Null,
                error("INTERNAL_FAULT", "$"),
            ),
            3,
        )
    } else if raw.len() > MAX_REQUEST {
        failure("REQUEST_LIMIT", "$")
    } else {
        match std::str::from_utf8(&raw) {
            Err(_) => failure("INVALID_UTF8", "$"),
            Ok(raw) => std::panic::catch_unwind(|| process(raw)).unwrap_or_else(|_| {
                (
                    response(
                        Value::Null,
                        Value::Null,
                        "model-fault",
                        Value::Null,
                        error("INTERNAL_FAULT", "$"),
                    ),
                    3,
                )
            }),
        }
    };
    let encoded = match json::stringify_bounded(&answer, MAX_RESPONSE - 1) {
        Ok(s) => s,
        Err(_) => {
            status = 3;
            json::stringify(&response(
                Value::Null,
                Value::Null,
                "model-fault",
                Value::Null,
                error("RESPONSE_LIMIT", "$"),
            ))
        }
    };
    let mut out = io::stdout().lock();
    if out
        .write_all(encoded.as_bytes())
        .and_then(|_| out.write_all(b"\n"))
        .and_then(|_| out.flush())
        .is_err()
    {
        status = 3;
    }
    std::process::exit(status);
}
#[cfg(test)]
mod tests {
    use super::*;
    fn req(op: &str, input: Value) -> Value {
        object(vec![
            ("schema", string("microgauge-native-request/1")),
            ("modelRevision", string(MODEL)),
            ("operation", string(op)),
            ("seed", num(1)),
            ("limits", limits()),
            ("input", input),
        ])
    }
    #[test]
    fn valid_request() {
        let (r, code) = process(&json::stringify(&req(
            "generate",
            object(vec![("steps", num(24)), ("scenario", string("valid"))]),
        )));
        assert_eq!(code, 0);
        assert_eq!(field(&r, "outcome").as_str(), Some("ok"));
    }
    #[test]
    fn bounds() {
        for (cases, steps) in [(0, 1), (129, 1), (128, 128), (1, 0), (1, 129)] {
            assert_eq!(
                process(&json::stringify(&req(
                    "fuzz",
                    object(vec![("cases", num(cases)), ("steps", num(steps))])
                )))
                .1,
                2
            );
        }
    }
    #[test]
    fn exact_request() {
        let mut v = req("fuzz", object(vec![("cases", num(1)), ("steps", num(1))]));
        if let Value::Object(ref mut a) = v {
            a.push(("extra".into(), Value::Null));
        }
        assert_eq!(process(&json::stringify(&v)).1, 2);
        assert_eq!(process("{} {}").1, 2);
    }
}
