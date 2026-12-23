---
"ai-engineering": patch
---

The guards now judge a write by the file it lands on, following symbolic links, including links the same command creates. They also refuse a write to your policy files, a write of an AWS access key into a file, and a force push to `main` or `master`. Force pushing another branch, reading your policy files and searching for a key stay allowed.
