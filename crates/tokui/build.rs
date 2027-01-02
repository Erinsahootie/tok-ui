// Builds the tokui Tok library object with tokc and links it.
// Requires a tok-lang checkout: $TOK_LANG, else ../../tok-lang
// relative to the tok-ui repo root, else ../tok-lang. Honest
// failure: if tokc is missing we panic with instructions --
// there is no prebuilt object in the source tarball.
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

// Finds the tok-lang checkout used to build the library object.
fn find_tok_lang(repo: &Path) -> PathBuf {
    if let Ok(d) = env::var("TOK_LANG") {
        return PathBuf::from(d);
    }
    for cand in [repo.join("../tok-lang"), repo.join("../../tok-lang")] {
        if cand.join("tokc.py").exists() {
            return cand;
        }
    }
    panic!(
        "tokui crate: tok-lang not found. Set TOK_LANG=/path/to/tok-lang \
         (the Tok compiler builds the library object at build time)."
    );
}

// Program entry point.
fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let repo = manifest.join("../..").canonicalize().unwrap();
    let tok_lang = find_tok_lang(&repo);
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let lib_src = repo.join("tokui_lib.tok");
    println!("cargo:rerun-if-changed={}", lib_src.display());
    println!("cargo:rerun-if-changed={}", repo.join("tokui.tok").display());
    println!("cargo:rerun-if-changed={}", repo.join("font.tok").display());
    println!("cargo:rerun-if-env-changed=TOK_LANG");

    let stem = out.join("tokui_lib");
    let status = Command::new("python3")
        .arg(tok_lang.join("tokc.py"))
        .arg(&lib_src)
        .args(["--target", "x86_64", "--lib", "-o"])
        .arg(&stem)
        .status()
        .expect("run tokc.py");
    assert!(status.success(), "tokc failed building tokui_lib.tok");
    let asm = out.join("tokui_lib.s");
    let obj = out.join("tokui_lib.o");
    let cc = env::var("CC").unwrap_or_else(|_| "clang".into());
    let status = Command::new(&cc)
        .args(["-c", "-fPIC"])
        .arg(&asm)
        .arg("-o")
        .arg(&obj)
        .status()
        .expect("assemble tokui_lib.s");
    assert!(status.success(), "assembling tokui_lib.s failed");
    let status = Command::new("ar")
        .arg("rcs")
        .arg(out.join("libtokui.a"))
        .arg(&obj)
        .status()
        .expect("ar libtokui.a");
    assert!(status.success(), "ar failed");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=tokui");
    println!("cargo:rustc-link-lib=m");
}
