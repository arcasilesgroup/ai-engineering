# HTTP interfaces

- `api.openapi-lint`: Each HTTP interface is described by an OpenAPI document that passes its linter. Only in a project with an HTTP interface. Source: OpenAPI 3.1.0 section 4.8.1.
- `api.contract-tests`: A test proves the running service answers as its OpenAPI document says. Only in a project with an HTTP interface. Source: house rule: a description nobody tests stops matching the service.
- `api.authorisation-tests`: A new endpoint comes with a test that a caller without the right permission is refused. Only in a project with an HTTP interface. Source: OWASP ASVS 5.0.0 requirement 8.2.2; OWASP ASVS 5.0.0 requirement 8.3.1; Commission Implementing Regulation (EU) 2024/2690 Annex point 11.1.2; ENISA Technical Implementation Guidance mapping table v1.2 A.8.3.
