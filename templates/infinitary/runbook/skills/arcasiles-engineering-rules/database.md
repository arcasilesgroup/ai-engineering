# Databases

- `data.migration-safety`: A database migration does not lock or drop what the running version still uses. Only in a project with a database. Source: house rule: an unsafe migration stops the service while it deploys.
- `data.schema-changes`: A change to a database schema is detected and shown in the pull request. Only in a project with a database. Source: Regulation (EU) 2016/679 Article 25; Commission Implementing Regulation (EU) 2024/2690 Annex point 6.4.2; ENISA Technical Implementation Guidance mapping table v1.2 A.8.32.
