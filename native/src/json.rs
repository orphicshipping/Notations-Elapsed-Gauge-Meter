//! A small, dependency-free JSON representation for the bounded wire protocol.
//!
//! Objects retain source insertion order and duplicate *decoded* member names
//! are rejected. Outer transport parsing accepts Unicode scalar strings; inner
//! model parsing preserves UTF-16 identity, including lone surrogate escapes,
//! with an injective internal encoding used only before model validation.
//! Number grammar is JSON grammar; overflow is retained as infinity so callers
//! can distinguish syntactically valid JSON from an invalid numeric domain.

use std::collections::BTreeSet;
use std::fmt::Write;

const MAX_DEPTH: usize = 16;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<Value>),
    Object(Vec<(String, Value)>),
}

impl Value {
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Self::Object(entries) => entries
                .iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::String(value) => Some(value),
            _ => None,
        }
    }

    pub fn as_array(&self) -> Option<&Vec<Value>> {
        match self {
            Self::Array(value) => Some(value),
            _ => None,
        }
    }

    /// Accept precisely nonnegative, finite, safe ECMAScript integers.
    /// Negative zero is intentionally excluded from the protocol's domain.
    pub fn as_u64(&self) -> Option<u64> {
        match self {
            Self::Number(value)
                if value.is_finite()
                    && !value.is_sign_negative()
                    && *value <= MAX_SAFE_INTEGER
                    && value.fract() == 0.0 =>
            {
                Some(*value as u64)
            }
            _ => None,
        }
    }
}

pub fn object(entries: Vec<(&str, Value)>) -> Value {
    Value::Object(
        entries
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value))
            .collect(),
    )
}

pub fn string(value: &str) -> Value {
    Value::String(value.to_owned())
}

pub fn num(value: u64) -> Value {
    Value::Number(value as f64)
}

pub fn parse(raw: &str) -> Result<Value, ()> {
    parse_with_string_domain(raw, false)
}

/// Internal trace parsing preserves JSON's UTF-16 identity even for lone
/// surrogates. A decoded NUL becomes NUL + "u0000", and an unpaired surrogate
/// becomes NUL + "s" + its four uppercase hexadecimal digits. Encoding every
/// decoded NUL makes this mapping injective for values and member names.
///
/// These encoded strings are for model validation only, never serialization:
/// the model's accepted strings are ASCII identifiers and fixed literals, so
/// all encoded strings are rejected as invalid protocol values or field names.
/// Outer transport strings must instead use the scalar-only `parse` function.
pub fn parse_model(raw: &str) -> Result<Value, ()> {
    parse_with_string_domain(raw, true)
}

fn parse_with_string_domain(raw: &str, model_strings: bool) -> Result<Value, ()> {
    let mut parser = Parser {
        raw,
        offset: 0,
        model_strings,
    };
    let value = parser.value(0)?;
    parser.whitespace();
    if parser.offset == raw.len() {
        Ok(value)
    } else {
        Err(())
    }
}

fn hex_quad_at(bytes: &[u8], start: usize) -> Option<u16> {
    let mut result = 0;
    for offset in 0..4 {
        let digit = match *bytes.get(start + offset)? {
            byte @ b'0'..=b'9' => byte - b'0',
            byte @ b'a'..=b'f' => byte - b'a' + 10,
            byte @ b'A'..=b'F' => byte - b'A' + 10,
            _ => return None,
        };
        result = result * 16 + u16::from(digit);
    }
    Some(result)
}

struct Parser<'a> {
    raw: &'a str,
    offset: usize,
    model_strings: bool,
}

impl Parser<'_> {
    fn peek(&self) -> Option<u8> {
        self.raw.as_bytes().get(self.offset).copied()
    }

    fn whitespace(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.offset += 1;
        }
    }

    fn consume(&mut self, byte: u8) -> Result<(), ()> {
        if self.peek() == Some(byte) {
            self.offset += 1;
            Ok(())
        } else {
            Err(())
        }
    }

    fn literal(&mut self, literal: &str, value: Value) -> Result<Value, ()> {
        if self.raw[self.offset..].starts_with(literal) {
            self.offset += literal.len();
            Ok(value)
        } else {
            Err(())
        }
    }

    fn value(&mut self, depth: usize) -> Result<Value, ()> {
        self.whitespace();
        match self.peek() {
            Some(b'n') => self.literal("null", Value::Null),
            Some(b't') => self.literal("true", Value::Bool(true)),
            Some(b'f') => self.literal("false", Value::Bool(false)),
            Some(b'"') => self.quoted_string().map(Value::String),
            Some(b'[') if depth < MAX_DEPTH => self.array(depth + 1),
            Some(b'{') if depth < MAX_DEPTH => self.object(depth + 1),
            Some(b'-' | b'0'..=b'9') => self.number(),
            _ => Err(()),
        }
    }

    fn array(&mut self, depth: usize) -> Result<Value, ()> {
        self.consume(b'[')?;
        self.whitespace();
        let mut values = Vec::new();
        if self.peek() == Some(b']') {
            self.offset += 1;
            return Ok(Value::Array(values));
        }
        loop {
            values.push(self.value(depth)?);
            self.whitespace();
            match self.peek() {
                Some(b']') => {
                    self.offset += 1;
                    return Ok(Value::Array(values));
                }
                Some(b',') => self.offset += 1,
                _ => return Err(()),
            }
        }
    }

    fn object(&mut self, depth: usize) -> Result<Value, ()> {
        self.consume(b'{')?;
        self.whitespace();
        let mut entries = Vec::new();
        let mut names = BTreeSet::new();
        if self.peek() == Some(b'}') {
            self.offset += 1;
            return Ok(Value::Object(entries));
        }
        loop {
            self.whitespace();
            let key = self.quoted_string()?;
            if !names.insert(key.clone()) {
                return Err(());
            }
            self.whitespace();
            self.consume(b':')?;
            entries.push((key, self.value(depth)?));
            self.whitespace();
            match self.peek() {
                Some(b'}') => {
                    self.offset += 1;
                    return Ok(Value::Object(entries));
                }
                Some(b',') => self.offset += 1,
                _ => return Err(()),
            }
        }
    }

    fn hex_quad(&mut self) -> Result<u16, ()> {
        let mut result = 0;
        for _ in 0..4 {
            let digit = match self.peek() {
                Some(byte @ b'0'..=b'9') => byte - b'0',
                Some(byte @ b'a'..=b'f') => byte - b'a' + 10,
                Some(byte @ b'A'..=b'F') => byte - b'A' + 10,
                _ => return Err(()),
            };
            result = result * 16 + u16::from(digit);
            self.offset += 1;
        }
        Ok(result)
    }

    fn quoted_string(&mut self) -> Result<String, ()> {
        self.consume(b'"')?;
        let mut result = String::new();
        let mut segment = self.offset;
        loop {
            match self.peek() {
                Some(b'"') => {
                    result.push_str(&self.raw[segment..self.offset]);
                    self.offset += 1;
                    return Ok(result);
                }
                Some(b'\\') => {
                    result.push_str(&self.raw[segment..self.offset]);
                    self.offset += 1;
                    let escape = self.peek().ok_or(())?;
                    self.offset += 1;
                    match escape {
                        b'"' => result.push('"'),
                        b'\\' => result.push('\\'),
                        b'/' => result.push('/'),
                        b'b' => result.push('\u{0008}'),
                        b'f' => result.push('\u{000c}'),
                        b'n' => result.push('\n'),
                        b'r' => result.push('\r'),
                        b't' => result.push('\t'),
                        b'u' => {
                            let first = self.hex_quad()?;
                            let scalar = match first {
                                0xd800..=0xdbff => {
                                    let bytes = self.raw.as_bytes();
                                    let second = if bytes.get(self.offset) == Some(&b'\\')
                                        && bytes.get(self.offset + 1) == Some(&b'u')
                                    {
                                        hex_quad_at(bytes, self.offset + 2)
                                    } else {
                                        None
                                    };
                                    if let Some(second @ 0xdc00..=0xdfff) = second {
                                        self.offset += 6;
                                        Some(
                                            0x10000
                                                + ((u32::from(first) - 0xd800) << 10)
                                                + (u32::from(second) - 0xdc00),
                                        )
                                    } else if self.model_strings {
                                        write!(result, "\0s{first:04X}")
                                            .expect("String formatting");
                                        None
                                    } else {
                                        return Err(());
                                    }
                                }
                                0xdc00..=0xdfff if self.model_strings => {
                                    write!(result, "\0s{first:04X}").expect("String formatting");
                                    None
                                }
                                0xdc00..=0xdfff => return Err(()),
                                0 if self.model_strings => {
                                    result.push_str("\0u0000");
                                    None
                                }
                                _ => Some(u32::from(first)),
                            };
                            if let Some(scalar) = scalar {
                                result.push(char::from_u32(scalar).ok_or(())?);
                            }
                        }
                        _ => return Err(()),
                    }
                    segment = self.offset;
                }
                Some(0x00..=0x1f) | None => return Err(()),
                // raw is valid UTF-8. Moving bytewise is safe because every
                // eventual slice boundary is an ASCII quote or backslash.
                Some(_) => self.offset += 1,
            }
        }
    }

    fn number(&mut self) -> Result<Value, ()> {
        let start = self.offset;
        if self.peek() == Some(b'-') {
            self.offset += 1;
        }
        match self.peek() {
            Some(b'0') => self.offset += 1,
            Some(b'1'..=b'9') => {
                self.offset += 1;
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.offset += 1;
                }
            }
            _ => return Err(()),
        }
        if self.peek() == Some(b'.') {
            self.offset += 1;
            let fraction_start = self.offset;
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.offset += 1;
            }
            if fraction_start == self.offset {
                return Err(());
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.offset += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.offset += 1;
            }
            let exponent_start = self.offset;
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.offset += 1;
            }
            if exponent_start == self.offset {
                return Err(());
            }
        }
        self.raw[start..self.offset]
            .parse::<f64>()
            .map(Value::Number)
            .map_err(|_| ())
    }
}

pub fn stringify(value: &Value) -> String {
    let mut output = String::new();
    write_value(value, &mut output);
    output
}

/// Measure with checked arithmetic before allocating the output buffer. The
/// exact-size allocation avoids both unchecked buffer growth and a transient
/// oversized response when the configured transport limit is exceeded.
pub fn stringify_bounded(value: &Value, max_bytes: usize) -> Result<String, ()> {
    let size = serialized_len(value, max_bytes)?;
    let mut output = String::with_capacity(size);
    write_value(value, &mut output);
    debug_assert_eq!(output.len(), size);
    Ok(output)
}

fn add_len(total: &mut usize, amount: usize, max_bytes: usize) -> Result<(), ()> {
    *total = total
        .checked_add(amount)
        .filter(|size| *size <= max_bytes)
        .ok_or(())?;
    Ok(())
}

fn string_len(value: &str, max_bytes: usize) -> Result<usize, ()> {
    let mut total = 0;
    add_len(&mut total, 2, max_bytes)?;
    for byte in value.bytes() {
        let amount = match byte {
            b'"' | b'\\' | b'\x08' | b'\x0c' | b'\n' | b'\r' | b'\t' => 2,
            0x00..=0x1f => 6,
            _ => 1,
        };
        add_len(&mut total, amount, max_bytes)?;
    }
    Ok(total)
}

fn serialized_len(value: &Value, max_bytes: usize) -> Result<usize, ()> {
    let mut total = 0;
    match value {
        Value::Null => add_len(&mut total, 4, max_bytes)?,
        Value::Bool(value) => add_len(&mut total, if *value { 4 } else { 5 }, max_bytes)?,
        Value::Number(value) => {
            let mut number = String::new();
            write_number(*value, &mut number);
            add_len(&mut total, number.len(), max_bytes)?;
        }
        Value::String(value) => return string_len(value, max_bytes),
        Value::Array(values) => {
            add_len(&mut total, 2, max_bytes)?;
            for (index, value) in values.iter().enumerate() {
                if index != 0 {
                    add_len(&mut total, 1, max_bytes)?;
                }
                let size = serialized_len(value, max_bytes - total)?;
                add_len(&mut total, size, max_bytes)?;
            }
        }
        Value::Object(entries) => {
            add_len(&mut total, 2, max_bytes)?;
            for (index, (key, value)) in entries.iter().enumerate() {
                if index != 0 {
                    add_len(&mut total, 1, max_bytes)?;
                }
                let size = string_len(key, max_bytes - total)?;
                add_len(&mut total, size, max_bytes)?;
                add_len(&mut total, 1, max_bytes)?;
                let size = serialized_len(value, max_bytes - total)?;
                add_len(&mut total, size, max_bytes)?;
            }
        }
    }
    Ok(total)
}

fn write_value(value: &Value, output: &mut String) {
    match value {
        Value::Null => output.push_str("null"),
        Value::Bool(value) => output.push_str(if *value { "true" } else { "false" }),
        Value::Number(value) => write_number(*value, output),
        Value::String(value) => write_string(value, output),
        Value::Array(values) => {
            output.push('[');
            for (index, value) in values.iter().enumerate() {
                if index != 0 {
                    output.push(',');
                }
                write_value(value, output);
            }
            output.push(']');
        }
        Value::Object(entries) => {
            output.push('{');
            for (index, (key, value)) in entries.iter().enumerate() {
                if index != 0 {
                    output.push(',');
                }
                write_string(key, output);
                output.push(':');
                write_value(value, output);
            }
            output.push('}');
        }
    }
}

fn write_string(value: &str, output: &mut String) {
    output.push('"');
    for character in value.chars() {
        match character {
            '"' => output.push_str("\\\""),
            '\\' => output.push_str("\\\\"),
            '\u{0008}' => output.push_str("\\b"),
            '\u{000c}' => output.push_str("\\f"),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            '\u{0000}'..='\u{001f}' => {
                // Formatting into a String cannot fail.
                write!(output, "\\u{:04x}", character as u32).expect("String formatting");
            }
            _ => output.push(character),
        }
    }
    output.push('"');
}

fn write_number(value: f64, output: &mut String) {
    if !value.is_finite() {
        output.push_str("null");
        return;
    }
    if value == 0.0 {
        output.push('0');
        return;
    }
    if value.is_sign_negative() {
        output.push('-');
    }

    // Rust supplies shortest round-trip decimal digits. Apply ECMAScript's
    // fixed/scientific notation thresholds and exponent spelling to those
    // digits, rather than using Rust's differing Display formatting rules.
    let shortest = value.abs().to_string();
    let (mantissa, exponent) = match shortest.find(['e', 'E']) {
        Some(index) => (
            &shortest[..index],
            shortest[index + 1..].parse::<i32>().expect("f64 exponent"),
        ),
        None => (shortest.as_str(), 0),
    };
    let mut point = mantissa.find('.').unwrap_or(mantissa.len()) as i32 + exponent;
    let mut digits: String = mantissa
        .chars()
        .filter(|character| *character != '.')
        .collect();
    let leading = digits.bytes().take_while(|byte| *byte == b'0').count();
    point -= leading as i32;
    digits.drain(..leading);
    while digits.ends_with('0') {
        digits.pop();
    }
    // Rust's shortest formatter can choose the upper decimal on an exact tie;
    // ECMAScript chooses the even decimal coefficient. Compare the midpoint
    // as exact powers of two and five, without another floating-point rounding.
    let coefficient = digits.parse::<u64>().expect("f64 decimal coefficient");
    if coefficient % 2 == 1
        && is_decimal_midpoint(
            value.abs(),
            coefficient * 2 - 1,
            point - digits.len() as i32,
        )
    {
        digits = (coefficient - 1).to_string();
        while digits.ends_with('0') {
            digits.pop();
        }
    }
    let length = digits.len() as i32;

    if point > 0 && point <= 21 {
        if length <= point {
            output.push_str(&digits);
            for _ in length..point {
                output.push('0');
            }
        } else {
            output.push_str(&digits[..point as usize]);
            output.push('.');
            output.push_str(&digits[point as usize..]);
        }
    } else if point <= 0 && point > -6 {
        output.push_str("0.");
        for _ in 0..-point {
            output.push('0');
        }
        output.push_str(&digits);
    } else {
        output.push_str(&digits[..1]);
        if digits.len() > 1 {
            output.push('.');
            output.push_str(&digits[1..]);
        }
        output.push('e');
        let exponent = point - 1;
        if exponent >= 0 {
            output.push('+');
        }
        write!(output, "{exponent}").expect("String formatting");
    }
}

/// Whether value == odd_coefficient * 10^decimal_power / 2 exactly.
fn is_decimal_midpoint(value: f64, mut odd_coefficient: u64, decimal_power: i32) -> bool {
    let bits = value.to_bits();
    let encoded_exponent = ((bits >> 52) & 0x7ff) as i32;
    let mut mantissa = bits & ((1_u64 << 52) - 1);
    let mut binary_power = if encoded_exponent == 0 {
        -1074
    } else {
        mantissa |= 1_u64 << 52;
        encoded_exponent - 1023 - 52
    };
    let trailing = mantissa.trailing_zeros();
    mantissa >>= trailing;
    binary_power += trailing as i32;
    if binary_power != decimal_power - 1 {
        return false;
    }
    if decimal_power >= 0 {
        for _ in 0..decimal_power {
            odd_coefficient = match odd_coefficient.checked_mul(5) {
                Some(coefficient) => coefficient,
                None => return false,
            };
        }
    } else {
        for _ in 0..-decimal_power {
            if odd_coefficient % 5 != 0 {
                return false;
            }
            odd_coefficient /= 5;
        }
    }
    mantissa == odd_coefficient
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_primitives_and_preserve_object_order() {
        let parsed = parse(r#" {"z":null,"a":[true,false,42,"ok"],"b":{}} "#).unwrap();
        assert_eq!(
            stringify(&parsed),
            r#"{"z":null,"a":[true,false,42,"ok"],"b":{}}"#
        );
        assert_eq!(parsed.get("a").unwrap().as_array().unwrap().len(), 4);
        assert_eq!(parsed.get("missing"), None);
        assert_eq!(string("value").as_str(), Some("value"));
        assert_eq!(num(123).as_u64(), Some(123));
        assert_eq!(
            stringify(&object(vec![("b", num(2)), ("a", num(1))])),
            r#"{"b":2,"a":1}"#
        );
    }

    #[test]
    fn reject_duplicate_decoded_names_per_object() {
        for raw in [
            r#"{"a":1,"a":2}"#,
            r#"{"a":1,"\u0061":2}"#,
            r#"{"𝄞":1,"\uD834\uDD1E":2}"#,
            r#"{"\n":1,"\u000a":2}"#,
        ] {
            assert!(parse(raw).is_err(), "accepted duplicate: {raw}");
        }
        assert!(parse(r#"{"a":1,"child":{"a":2}}"#).is_ok());
    }

    #[test]
    fn enforce_container_depth_sixteen() {
        let nested = |depth: usize| format!("{}0{}", "[".repeat(depth), "]".repeat(depth));
        assert!(parse(&nested(16)).is_ok());
        assert!(parse(&nested(17)).is_err());
        assert!(parse(&format!("{}{}{}", "[".repeat(15), "{}", "]".repeat(15))).is_ok());
        assert!(parse(&format!("{}{}{}", "[".repeat(16), "{}", "]".repeat(16))).is_err());
        assert!(parse(r#""[[[[[[[[[[[[[[[[[[[[""#).is_ok());
    }

    #[test]
    fn decode_unicode_and_preserve_literal_escape_text() {
        assert_eq!(parse(r#""\u0061\u00e9\uD834\uDD1E""#), Ok(string("aé𝄞")));
        assert_eq!(parse(r#""\udbff\udfff""#), Ok(string("\u{10ffff}")));
        assert_eq!(parse(r#""é😀\u0000""#), Ok(string("é😀\0")));
        assert_eq!(parse(r#""\\ud800""#), Ok(string("\\ud800")));
        for raw in [
            r#""\ud800""#,
            r#""\udfff""#,
            r#""\ud800\u0041""#,
            r#""\ud800x""#,
            r#""\uZZZZ""#,
        ] {
            assert!(parse(raw).is_err(), "accepted invalid Unicode: {raw}");
        }
    }

    #[test]
    fn internal_model_parser_preserves_utf16_identity_injectively() {
        assert_eq!(parse_model(r#""\ud800""#), Ok(string("\0sD800")));
        assert_eq!(parse_model(r#""\uDFFF""#), Ok(string("\0sDFFF")));
        assert_eq!(parse_model(r#""\u0000sD800""#), Ok(string("\0u0000sD800")));
        assert_eq!(
            parse_model(r#""\ud800\ud800""#),
            Ok(string("\0sD800\0sD800"))
        );
        assert_eq!(parse_model(r#""\ud800\u0061""#), Ok(string("\0sD800a")));
        assert_eq!(parse_model(r#""\ud800\udc00""#), Ok(string("\u{10000}")));
        assert_eq!(
            parse_model(r#""\ud800\\udc00""#),
            Ok(string("\0sD800\\udc00"))
        );
        assert!(parse_model(r#"{"\ud800":1,"\ud801":2,"\u0000sD800":3}"#).is_ok());
        assert!(parse_model(r#"{"\ud800":1,"\uD800":2}"#).is_err());
        assert!(parse_model(r#"{"\u0000":1,"\u0000":2}"#).is_err());
        assert!(parse_model(r#"{"𝄞":1,"\uD834\uDD1E":2}"#).is_err());
        assert!(parse_model(r#""\ud800\uZZZZ""#).is_err());
        assert!(parse_model(r#""\ud800\"#).is_err());
        assert!(parse(r#""\ud800""#).is_err());
    }

    #[test]
    fn escape_strings_like_json_stringify() {
        let text = "\"\\/\u{0008}\u{000c}\n\r\t\0\u{0001}\u{001f}é😀\u{2028}\u{2029}";
        let serialized = stringify(&string(text));
        assert_eq!(
            serialized,
            "\"\\\"\\\\/\\b\\f\\n\\r\\t\\u0000\\u0001\\u001fé😀\u{2028}\u{2029}\""
        );
        assert_eq!(parse(&serialized), Ok(string(text)));
    }

    #[test]
    fn reject_invalid_json_grammar() {
        for raw in [
            "",
            " ",
            "null true",
            "[]{}",
            "truex",
            "Null",
            "NaN",
            "Infinity",
            "-Infinity",
            "+1",
            "01",
            "-01",
            ".1",
            "1.",
            "1e",
            "1e+",
            "--1",
            "-",
            "1_0",
            "[1,]",
            "[,1]",
            "[1 2]",
            "{\"a\":1,}",
            "{\"a\" 1}",
            "{a:1}",
            "[}",
            "\u{00a0}null",
            "\u{feff}null",
            "\"line\nfeed\"",
            "\"\\v\"",
            "\"unterminated",
        ] {
            assert!(parse(raw).is_err(), "accepted invalid JSON: {raw:?}");
        }
    }

    #[test]
    fn parse_numbers_before_domain_validation() {
        for raw in ["1.0", "1e0", "10e-1", "0", "9007199254740991"] {
            assert!(
                parse(raw).unwrap().as_u64().is_some(),
                "rejected integer: {raw}"
            );
        }
        for raw in [
            "-0",
            "-0.0",
            "-0e0",
            "-1",
            "1.5",
            "9007199254740992",
            "1e400",
            "-1e400",
        ] {
            assert_eq!(parse(raw).unwrap().as_u64(), None, "accepted domain: {raw}");
        }
        assert!(matches!(parse("1e400"), Ok(Value::Number(value)) if value == f64::INFINITY));
        assert!(
            matches!(parse("-1e-400"), Ok(Value::Number(value)) if value == 0.0 && value.is_sign_negative())
        );
        assert_eq!(parse("1e-400").unwrap().as_u64(), Some(0));
        assert_eq!(Value::Number(f64::NAN).as_u64(), None);
        assert_eq!(string("1").as_u64(), None);
    }

    #[test]
    fn serialize_numeric_domains_and_ecmascript_thresholds() {
        for (number, expected) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (-42.0, "-42"),
            (1.5, "1.5"),
            (9_007_199_254_740_991.0, "9007199254740991"),
            (1e-6, "0.000001"),
            (1e-7, "1e-7"),
            (1e20, "100000000000000000000"),
            (1e21, "1e+21"),
            (1.2345e22, "1.2345e+22"),
            (-1.2345e-8, "-1.2345e-8"),
            (1816135668428787.25, "1816135668428787.2"),
            (23961161617365.0625, "23961161617365.062"),
            (-123357914027603.125, "-123357914027603.12"),
            (f64::INFINITY, "null"),
            (f64::NEG_INFINITY, "null"),
            (f64::NAN, "null"),
        ] {
            assert_eq!(stringify(&Value::Number(number)), expected);
        }
    }

    #[test]
    fn bounded_serialization_checks_utf8_and_escaped_byte_lengths() {
        let value = object(vec![(
            "é",
            Value::Array(vec![string("😀\0\n"), num(42), Value::Bool(false)]),
        )]);
        let expected = stringify(&value);
        assert_eq!(
            stringify_bounded(&value, expected.len()),
            Ok(expected.clone())
        );
        assert_eq!(stringify_bounded(&value, expected.len() - 1), Err(()));
        assert_eq!(stringify_bounded(&Value::Null, 0), Err(()));
        assert_eq!(stringify_bounded(&Value::Null, 3), Err(()));
        assert_eq!(stringify_bounded(&Value::Null, 4), Ok("null".to_owned()));
        assert_eq!(stringify_bounded(&value, usize::MAX), Ok(expected));
    }
}
