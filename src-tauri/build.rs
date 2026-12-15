fn main() {
    #[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/gujo");
        cc::Build::new()
            .flag("-fobjc-arc")
            .file("src/gujo/GujoDevice.m")
            .file("src/gujo/GujoUpdates.m")
            .compile("gujo_updates");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=Security");
        println!("cargo:rustc-link-lib=framework=LocalAuthentication");
    }
    tauri_build::build()
}
