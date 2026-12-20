# 1. Kotlin on the phone, Tauri on the laptop

**Decided:** the phone app is Kotlin and Compose. The desktop app is Tauri with a plain web page.

The phone needs a foreground service, a notification listener, SMS, call and media access, home screen widgets, quick settings tiles, Keystore keys tied to a
fingerprint, and thousands of dots at 120 frames a second. With Expo every one of those would have been a native module I write myself, plus a bridge.

The laptop window needs to look right in any size a tiling window manager gives it, and the design started as a web page. Tauri lets that page be the app, with the
system's own web view and a small Rust side.

**The price:** the look exists twice. The numbers that define it (curves, dot fields, colours) are kept the same by hand, and pictures of both are compared.
