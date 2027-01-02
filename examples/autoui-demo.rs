// Auto-UI demo (Rust): plain functions, no UI code.
pub fn add(a: i64, b: i64) -> i64 { a + b }
// greet: returns the greeting name, uppercased when loud.
pub fn greet(name: String, loud: bool) -> String {
    if loud { name.to_uppercase() } else { name }
}
// scale: returns a value scaled by a factor.
pub fn scale(v: f64, factor: f64) -> f64 { v * factor }
// helper: returns its argument unchanged.
fn helper(x: i64) -> i64 { x }
// main: program entry point; prints a sample sum.
fn main() { println!("{}", add(2, 3)); }
