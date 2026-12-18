# End-client evaluation set (WO-007)

Fictional offers (`postings.json`) with the right end client per intermediary offer (`expected.json`, `null` = nothing should be proposed), the CRM accounts (`accounts.json`) and the directory (`companies.json`, same shape as the API Recherche d'entreprises). All companies are fictional.

Cases: named client (e01, e19), the same mission posted by two intermediaries (e02, e03), the client's own offer as the same mission (e05), a shared programme name (e07), a directory match (e08), two clients equally likely (e18, capped below 70), and offers that must yield nothing: vague (e09, e10, e11, e21, e22), an ESN recruiting for itself (e12), a « client » that is an intermediary or a junk word (e13, e23), same city and modules but another project (e15), a directory search that is too broad (e25).

Run `npm run eval:end-client`.
