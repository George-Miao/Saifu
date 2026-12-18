use std::env;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

fn files(dir: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(dir)
        .unwrap_or_else(|err| panic!("{}: {err}", dir.display()))
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "sql"))
}

fn main() {
    let root = Path::new("../sql/migrations");
    println!("cargo::rerun-if-changed={}", root.display());
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let mut output = File::create(out.join("migrations.rs")).unwrap();
    let mut names = Vec::new();
    for engine in ["sqlite", "postgres"] {
        let mut paths: Vec<_> = files(root).chain(files(&root.join(engine))).collect();
        paths.sort_unstable_by(|a, b| a.file_name().cmp(&b.file_name()));
        let mut steps = Vec::new();
        writeln!(output, "const {}: &[Migration] = &[", engine.to_uppercase()).unwrap();
        for (index, path) in paths.iter().enumerate() {
            let version = index + 1;
            let stem = path.file_stem().unwrap().to_str().unwrap();
            let name = stem
                .strip_prefix(&format!("{version:04}_"))
                .unwrap_or_else(|| {
                    panic!(
                        "{}: expected migration {version:04}_<name>.sql",
                        path.display()
                    )
                });
            assert!(
                !name.is_empty()
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'),
                "Invalid migration name: {stem}"
            );
            steps.push(stem.to_owned());
            let mut script = fs::read_to_string(path).unwrap().replace("\r\n", "\n");
            assert!(
                script.trim_end().ends_with(';'),
                "Missing semicolon: {stem}"
            );
            let checksum = format!("{:x}", Sha256::digest(&script));
            // Include the journal write in the same transaction as the DDL on both engines.
            script.push('\n');
            script.push_str(&format!(
                include_str!("../sql/store/record.sql"),
                version = version,
                name = name,
                checksum = checksum,
            ));
            writeln!(output, "Migration {{ version: {version}, name: {name:?}, checksum: {checksum:?}, script: {script:?} }},").unwrap();
        }
        writeln!(output, "];\n").unwrap();
        if engine == "sqlite" {
            names = steps;
        } else {
            assert_eq!(
                names, steps,
                "SQLite and PostgreSQL migration histories differ"
            );
        }
    }
}
