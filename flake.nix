{
  description = "Saifu development environment";

  inputs = {
    nixpkgs.url = "nixpkgs";
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      nixpkgs,
      devshell,
      rust-overlay,
      ...
    }:
    {
      devShells =
        nixpkgs.lib.genAttrs
          [
            "x86_64-linux"
            "aarch64-linux"
            "aarch64-darwin"
          ]
          (
            system:
            let
              pkgs = import nixpkgs {
                inherit system;
                overlays = [
                  devshell.overlays.default
                  rust-overlay.overlays.default
                ];
              };
            in
            {
              default = pkgs.devshell.mkShell {
                name = "saifu";
                packages = with pkgs; [
                  nodejs_24
                  pnpm
                  rust-bin.stable.latest.default
                  stdenv.cc
                  cmake
                  perl
                  pkg-config
                  postgresql_19
                  infisical
                ];
              };
            }
          );
    };
}
