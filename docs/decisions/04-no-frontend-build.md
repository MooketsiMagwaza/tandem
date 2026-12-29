# 4. No bundler and no packages in the window

**Decided:** the desktop page is HTML, CSS and JavaScript modules, loaded as they are written.

There is one page and one web view to support. A framework would save some DOM work and bring a build, hundreds of packages and their updates. The rules that are easy
to get wrong are pure modules (`store`, `figures`, `transfer`) that Node tests without a browser.

**The price:** updating the page is written by hand, and it has to be careful: a list that is rebuilt while a finger holds a button in it takes the button away.

## Looked at again on 29 December 2026

The question was whether the window should move to TypeScript and Tailwind. It stays as it is.

- **HTML and CSS can't go.** Tauri shows a web page, so TypeScript and Tailwind would only be another way to write the same one.
- **TypeScript.** Its checker went over all the modules as they are and had 61 complaints. None was a fault: 39 were properties it could not know about, such as Tauri's own, 10 compared
  a setting kept as text with a number, which works, and the other 12 were just as harmless.
- **Tailwind.** There are 4,300 lines of CSS with about 800 selectors, and only 43 of them appear in more than one file. The colours and themes already come from variables, and most of what is seen is drawn on a canvas,
  where Tailwind does nothing. Moving would mean rewriting every page and comparing it again at every window size, to end up with the same look.

**Look again when** a fault gets through that types would have caught, or when a second person works on the window. Then the first step is the checker over the same files in CI, with types in comments. It needs no build and
nothing has to be rewritten.
