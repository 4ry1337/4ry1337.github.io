# TODO

## Rewrite the bio

The bio on the home page is a draft. Write the final text in `content/_index.md`.

## Decide how to show the CVs

The navigation has two CV links: SWE and CUDA. On small screens, the navigation shows only icons. The two CV links then look the same.

Select one of these options:

- A CV page with links to the two PDFs.
- A modal that opens from one CV link in the navigation.

## Compile the Sass with Zola

Today, `static/style/index.min.css` is a committed build output. If the Sass changes and nobody runs a rebuild, the CSS is old.

Zola can compile the `sass/` folder. This change is not tested.

1. Set `compile_sass = true` in `config.toml`.
2. Add the prefix `_` to each Sass file that `sass/index.scss` loads. Zola compiles each Sass file that has no `_` prefix to a separate CSS file (unverified).
3. Change the stylesheet link in `templates/layouts/base.html` from `style/index.min.css` to the CSS file that Zola makes.
4. Delete `static/style/`.
5. Remove `static/style/` from `typos.toml`.

Verify the change:

1. Run `zola build`. Make sure that the build has no errors.
2. Make sure that `public/` has one CSS file for the site, and no CSS file for each partial.
3. Compare the rules in the new CSS file with the rules in the old `static/style/index.min.css`.
4. Open the home page, the notes list, one note and the tags page. Compare each page with the live site.
