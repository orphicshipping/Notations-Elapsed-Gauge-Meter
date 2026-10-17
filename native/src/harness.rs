//! Bounded deterministic synthetic generation, fuzzing, and signature reduction.
use crate::json::{num, object, string, stringify, Value};
use crate::model::{inspect, parse_trace};
fn get<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).expect("harness field")
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    get(v, k).as_str().expect("harness string")
}
fn a(v: &Value, k: &str) -> Vec<Value> {
    get(v, k).as_array().expect("harness array").clone()
}
fn set(v: &mut Value, k: &str, value: Value) {
    if let Value::Object(items) = v {
        if let Some((_, old)) = items.iter_mut().find(|(key, _)| key == k) {
            *old = value;
            return;
        }
    }
    panic!("harness object field");
}
struct Lcg(u32);
impl Lcg {
    fn next(&mut self) -> u32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        self.0
    }
}
fn command(op: &str, tick: u64, mut fields: Vec<(&str, Value)>) -> Value {
    let mut result = vec![("op", string(op)), ("tick", num(tick))];
    result.append(&mut fields);
    object(result)
}
pub fn generate(seed: u32, steps: usize, scenario: &str) -> String {
    let mut rng = Lcg(seed);
    let mut tick = 0;
    let mut commands = Vec::new();
    for i in 0..steps {
        tick += (rng.next() % 4) as u64;
        let cycle = i / 6;
        let bytes = Value::Array((0..8).map(|_| num((rng.next() % 256) as u64)).collect());
        let mut c = match i % 6 {
            0 => command(
                "allocate",
                tick,
                vec![("bufferId", string("source")), ("size", num(8))],
            ),
            1 => command(
                "allocate",
                tick,
                vec![("bufferId", string("destination")), ("size", num(8))],
            ),
            2 => command(
                "write",
                tick,
                vec![
                    ("bufferId", string("source")),
                    ("offset", num(0)),
                    ("bytes", bytes),
                ],
            ),
            3 => command(
                "enqueue",
                tick,
                vec![
                    ("jobId", string(&format!("job{cycle}"))),
                    ("sourceId", string("source")),
                    ("destinationId", string("destination")),
                    ("sourceOffset", num(0)),
                    ("destinationOffset", num(0)),
                    ("length", num(8)),
                ],
            ),
            4 => command(
                "complete",
                tick,
                vec![("jobId", string(&format!("job{cycle}")))],
            ),
            _ => command("reset", tick, vec![]),
        };
        if scenario == "mixed" {
            match rng.next() % 10 {
                0 => c = command("complete", tick, vec![("jobId", string("missing"))]),
                1 => {
                    c = command(
                        "write",
                        tick,
                        vec![
                            ("bufferId", string("source")),
                            ("offset", num(64)),
                            ("bytes", Value::Array(vec![num((rng.next() % 256) as u64)])),
                        ],
                    )
                }
                2 => set(&mut c, "tick", num(tick.saturating_sub(7))),
                3 => {
                    c = command(
                        "allocate",
                        tick,
                        vec![("bufferId", string("source")), ("size", num(64))],
                    )
                }
                _ => {}
            }
        }
        if scenario == "refusal" && i == steps - 1 {
            c = command("complete", tick, vec![("jobId", string("missing"))]);
        }
        commands.push(c);
    }
    stringify(&object(vec![
        ("schema", string("microgauge-simulated-interface/1")),
        (
            "traceId",
            string(&format!("seed{seed}-{scenario}-n{steps}")),
        ),
        (
            "provenance",
            object(vec![
                ("kind", string("synthetic")),
                ("generator", string("offline-seeded-v1")),
                ("assertion", string("invented-command-sequence")),
            ]),
        ),
        ("commands", Value::Array(commands)),
    ]))
}
const RECIPES: [&str; 10] = [
    "valid",
    "mixed",
    "refusal",
    "truncated-json",
    "duplicate-decoded-key",
    "unknown-field",
    "nonfinite-number",
    "non-synthetic-provenance",
    "invalid-integer",
    "excess-depth",
];
fn replace_tick(raw: &str, value: &str) -> String {
    let start = raw.find("\"tick\":").unwrap() + 7;
    let end = start + raw[start..].bytes().take_while(u8::is_ascii_digit).count();
    format!("{}{}{}", &raw[..start], value, &raw[end..])
}
fn mutate(raw: String, recipe: &str) -> String {
    match recipe {
        "truncated-json" => raw[..raw.len() - 1].into(),
        "duplicate-decoded-key" => raw.replacen(
            "\"schema\":",
            "\"sch\\u0065ma\":\"duplicate\",\"schema\":",
            1,
        ),
        "unknown-field" => raw.replacen('{', "{\"unsupported\":true,", 1),
        "nonfinite-number" => replace_tick(&raw, "1e999"),
        "non-synthetic-provenance" => {
            raw.replacen("\"kind\":\"synthetic\"", "\"kind\":\"observed\"", 1)
        }
        "invalid-integer" => replace_tick(&raw, "-0"),
        "excess-depth" => format!("{}{}{}", "[".repeat(18), raw, "]".repeat(18)),
        _ => raw,
    }
}
pub fn run_fuzz(seed: u32, cases: usize, steps: usize) -> Value {
    let mut rng = Lcg(seed);
    let mut results = Vec::new();
    let (mut accepted, mut parser, mut refused, mut failures) = (0, 0, 0, 0);
    for index in 0..cases {
        let case_seed = rng.next();
        let recipe = RECIPES[index % RECIPES.len()];
        let scenario = if ["valid", "mixed", "refusal"].contains(&recipe) {
            recipe
        } else {
            "valid"
        };
        let raw = mutate(generate(case_seed, steps, scenario), recipe);
        let result = inspect(&raw);
        match s(&result, "classification") {
            "accepted" => accepted += 1,
            "expected-parser-rejection" => parser += 1,
            "expected-model-refusal" => refused += 1,
            _ => failures += 1,
        }
        results.push(object(vec![
            ("index", num(index as u64)),
            ("caseSeed", num(case_seed as u64)),
            ("recipe", string(recipe)),
            ("rawText", string(&raw)),
            ("inspection", result),
        ]));
    }
    object(vec![
        ("cases", Value::Array(results)),
        (
            "summary",
            object(vec![
                ("accepted", num(accepted)),
                ("expectedParserRejections", num(parser)),
                ("expectedModelRefusals", num(refused)),
                ("unexpectedFailures", num(failures)),
            ]),
        ),
    ])
}
fn matched(result: &Value, target: &str) -> bool {
    a(result, "signatures")
        .iter()
        .any(|v| v.as_str() == Some(target))
}
fn witness(raw: &str, units: usize, result: Value) -> Value {
    object(vec![
        ("rawText", string(raw)),
        ("units", num(units as u64)),
        ("inspection", result),
    ])
}
#[derive(Clone)]
enum Units {
    Commands(Vec<Value>),
    Text(Vec<char>),
}
impl Units {
    fn len(&self) -> usize {
        match self {
            Self::Commands(v) => v.len(),
            Self::Text(v) => v.len(),
        }
    }
    fn removed(&self, start: usize, count: usize) -> Self {
        match self {
            Self::Commands(v) => Self::Commands(
                v.iter()
                    .take(start)
                    .chain(v.iter().skip(start + count))
                    .cloned()
                    .collect(),
            ),
            Self::Text(v) => Self::Text(
                v.iter()
                    .take(start)
                    .chain(v.iter().skip(start + count))
                    .copied()
                    .collect(),
            ),
        }
    }
    fn raw(&self, document: &Option<Value>) -> String {
        match self {
            Self::Commands(v) => {
                let mut doc = document.clone().unwrap();
                set(&mut doc, "commands", Value::Array(v.clone()));
                stringify(&doc)
            }
            Self::Text(v) => v.iter().collect(),
        }
    }
}
pub fn minimize(raw: &str, target: &str, max_calls: usize) -> Result<Value, ()> {
    let initial = inspect(raw);
    if !matched(&initial, target) {
        return Err(());
    }
    let document = parse_trace(raw).ok();
    let mode = if document.is_some() {
        "command-deletion"
    } else {
        "text-deletion"
    };
    let mut units = if let Some(ref doc) = document {
        Units::Commands(a(doc, "commands"))
    } else {
        Units::Text(raw.chars().collect())
    };
    let original_units = units.len();
    if max_calls
        * document
            .as_ref()
            .map(|d| a(d, "commands").len())
            .unwrap_or(1)
            .max(1)
        > 65536
    {
        return Err(());
    }
    let mut best_raw = raw.to_owned();
    let mut best = initial.clone();
    let mut calls = 1;
    let mut granularity = 2;
    let mut fixed = units.len() == 0;
    let mut attempts = Vec::new();
    while units.len() > 0 && calls < max_calls {
        let chunk = units.len().div_ceil(granularity);
        let mut reduced = false;
        let mut start = 0;
        while start < units.len() && calls < max_calls {
            let candidate_units = units.removed(start, chunk);
            let candidate = candidate_units.raw(&document);
            let result = inspect(&candidate);
            let matched_target = matched(&result, target);
            calls += 1;
            attempts.push(object(vec![
                ("oracleCall", num(calls as u64)),
                ("units", num(candidate_units.len() as u64)),
                ("matchedTarget", Value::Bool(matched_target)),
                ("classification", get(&result, "classification").clone()),
                ("signatures", get(&result, "signatures").clone()),
            ]));
            if matched_target {
                units = candidate_units;
                best_raw = candidate;
                best = result;
                granularity = 2.max(granularity.saturating_sub(1));
                reduced = true;
                break;
            }
            start += chunk;
        }
        if units.len() == 0 {
            fixed = true;
        }
        if !reduced {
            if granularity >= units.len() && calls < max_calls {
                fixed = true;
                break;
            }
            granularity = units.len().min(granularity * 2);
        }
    }
    Ok(object(vec![
        ("target", string(target)),
        ("mode", string(mode)),
        ("original", witness(raw, original_units, initial)),
        ("minimized", witness(&best_raw, units.len(), best)),
        ("oracleCalls", num(calls as u64)),
        ("attempts", Value::Array(attempts)),
        (
            "stoppingReason",
            string(if fixed {
                "deletion-fixed-point"
            } else {
                "oracle-budget-exhausted"
            }),
        ),
        ("globallyMinimal", Value::Bool(false)),
    ]))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn generation_determinism() {
        assert_eq!(generate(1, 24, "mixed"), generate(1, 24, "mixed"));
        assert_ne!(generate(1, 24, "mixed"), generate(2, 24, "mixed"));
        assert_eq!(
            s(&inspect(&generate(0, 128, "valid")), "classification"),
            "accepted"
        );
    }
    #[test]
    fn recipes_and_counts() {
        let f = run_fuzz(1, 10, 24);
        assert_eq!(
            get(get(&f, "summary"), "expectedParserRejections").as_u64(),
            Some(7)
        );
        assert_eq!(
            get(get(&f, "summary"), "unexpectedFailures").as_u64(),
            Some(0)
        );
    }
    #[test]
    fn reduction_preserves_target() {
        let r = minimize(&generate(1, 24, "refusal"), "refusal:JOB_UNKNOWN", 128).unwrap();
        assert_eq!(get(get(&r, "minimized"), "units").as_u64(), Some(1));
        assert!(matched(
            get(get(&r, "minimized"), "inspection"),
            "refusal:JOB_UNKNOWN"
        ));
        assert_eq!(get(&r, "globallyMinimal"), &Value::Bool(false));
    }
    #[test]
    fn no_fabricated_target() {
        assert!(minimize(&generate(1, 12, "valid"), "unexpected:imaginary", 12).is_err());
    }
    #[test]
    fn parser_reduction_budget() {
        let r = minimize("{", "parser:INVALID_JSON:$", 1).unwrap();
        assert_eq!(get(&r, "oracleCalls").as_u64(), Some(1));
        assert_eq!(s(&r, "stoppingReason"), "oracle-budget-exhausted");
    }
}
