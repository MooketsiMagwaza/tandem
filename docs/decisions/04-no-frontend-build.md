# 4. No bundler and no packages in the window

**Decided:** the desktop page is HTML, CSS and JavaScript modules, loaded as they are written.

There is one page and one web view to support. A framework would save some DOM work and bring a build, hundreds of packages and their updates. The rules that are easy
to get wrong are pure modules (`store`, `figures`, `transfer`) that Node tests without a browser.

**The price:** updating the page is written by hand, and it has to be careful: a list that is rebuilt while a finger holds a button in it takes the button away.
