# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added
- Swipe between pages on the phone. The bar at the bottom follows the finger.
- A widget gallery on both devices, with undo and reset. Files, clipboard and locking the laptop are widgets now.
- Claude and Codex as two cards with their own marks, both windows, reset times, and each account by itself.
- Day shows CPU, memory, temperature and battery together, over 6 hours, a day or a week, with every agent that worked.
- Filters for agents, and the tool's name on every one.
- The last numbers seen are on screen at once when the phone app opens, with how old they are.
- An interrupted file goes on from where the laptop says it was.

### Changed
- The big display is shorter, and what it shows is no longer also a tile.
- Every page says whether it is connecting, waiting, empty or offline, and offers a way on.
- The list of running programs is made only while somebody looks at it.
- The phone app is built for 64-bit ARM alone, which makes it much smaller.

### Fixed
- Holding to approve is no longer interrupted by news about something else.
- Copied text goes to the phone only if you turned that on. There is one switch for it, and it works.
- Text pasted into the terminal is shown in full before it runs, and can hide neither line ends nor control characters.
- Titles and commands are no longer written to the history file.
- Opening Files from a shortcut works when Tandem was closed.

### Security
- Email addresses in usage records are dropped where they are read.
