---
"ai-engineering": patch
---

Where the file system allows neither symbolic links nor Windows junctions, each coding agent's skills folder holds copies. `ai-eng update` now brings the copies it wrote to the installed version, including copies older releases left behind. It keeps a copy you edited and names it, and `ai-eng doctor` says when a copy is out of date instead of calling the folder empty.

From this version on, an older copy nobody edited also goes when ai-eng stops shipping its skill, or when you uninstall ai-eng.
