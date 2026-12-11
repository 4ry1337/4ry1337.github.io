{ pkgs, ... }:

{
  # devenv has no HTML, CSS or Sass module: their tools are in packages.
  languages = {
    javascript.enable = true;
    nix.enable = true;
  };

  packages = with pkgs; [
    zola
    dart-sass
    nixfmt
    taplo
    typos-lsp
    vscode-langservers-extracted # HTML, CSS/SCSS and JSON language servers
    yaml-language-server
  ];

  git-hooks.hooks = {
    typos.enable = true;
    gitleaks.enable = true;
    actionlint.enable = true;
    zizmor.enable = true;
    nixfmt.enable = true;
    deadnix.enable = true;
    statix.enable = true;
    taplo.enable = true;
    check-toml.enable = true;
    check-yaml.enable = true;
    check-merge-conflicts.enable = true;
    check-added-large-files.enable = true;
  };

  # See full reference at https://devenv.sh/reference/options/
}
