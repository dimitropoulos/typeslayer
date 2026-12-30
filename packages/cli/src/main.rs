use typeslayer_core::analyze_trace::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let mut o = AnalyzeTraceOptions::default();
    if let Some(ms) = a.get(2) {
        o.force_millis = ms.parse().unwrap();
        o.skip_millis = a[3].parse().unwrap();
    }
    match analyze(std::path::Path::new(&a[1]), &o) {
        Ok(r) => println!("{}", serde_json::to_string_pretty(&r).unwrap()),
        Err(e) => {
            eprintln!("ERROR {e}");
            std::process::exit(2)
        }
    }
}
