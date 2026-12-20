# Only unused code is removed. Names stay, so a crash report can be read.
-dontobfuscate
# Found by name while the app starts: the widget's background work and its database.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.** { *; }
-keep class androidx.glance.** { *; }
-keep class * extends androidx.work.ListenableWorker { <init>(...); }
# The terminal's C++ code calls back into these by name.
-keep class org.connectbot.terminal.** { *; }
-keepclasseswithmembernames,includedescriptorclasses class * { native <methods>; }
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
