//! tokui Rust embedding example: compile + paint in-process.
//!   cargo run --example hello   (writes hello.ppm)
fn main() {
    println!("tokui {}", tokui::version());
    let mut ui = tokui::Tokui::new().expect("tokui instance");
    ui.compile(
        "window \"hello\" { col gap=3 pad=4 { \
           heading \"hello from Rust\" \
           label \"compiled and painted in-process\" \
           button \"Primary\" primary } }",
        "hello.tui",
        480,
        320,
    )
    .expect("compile");
    println!("nodes {}, draw ops {}", ui.nodes(), ui.draw_ops());
    ui.paint();
    std::fs::write("hello.ppm", ui.ppm()).expect("write hello.ppm");
    println!("wrote hello.ppm");
}
