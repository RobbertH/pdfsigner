# Logo sources

Vector sources for the Paraf app icon: a cursive "P" whose stem runs into a
paraph (initialling) flourish.

| File | Rendered to |
| --- | --- |
| `icon.svg` | `assets/icon.png` (1024, alpha flattened) and `assets/favicon.png` (48) |
| `mark-accent.svg` | `assets/splash-icon.png` (1024, transparent) |
| `mark-white-safe.svg` | `assets/android-icon-foreground.png` (512) and `assets/android-icon-monochrome.png` (432); the mark is scaled into the adaptive-icon safe zone |
| `bg.svg` | `assets/android-icon-background.png` (512) |

Any SVG renderer works; on a Mac without extra tools, QuickLook does:

```sh
qlmanage -t -s 1024 -o out icon.svg   # writes out/icon.svg.png
```

The iOS App Store icon must not have an alpha channel, so flatten `icon.png`
before committing (for example by drawing it into an opaque RGB context).
