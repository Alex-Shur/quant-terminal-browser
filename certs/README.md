# MOEX certificates

The Python and Node.js market proxies load these public certificates for the allowed ISS and MOEX RSS requests only. Keep both files alongside the project. They are outside the web root and are never installed in the operating system or browser.

| File | Issuer chain | Expires (UTC) | SHA-256 fingerprint of DER |
| --- | --- | --- | --- |
| [moex-root.pem](moex-root.pem) | Russian Trusted Root CA | 2032-02-27 | `D26D2D0231B7C39F92CC738512BA54103519E4405D68B5BD703E9788CA8ECF31` |
| [moex-sub-2024.pem](moex-sub-2024.pem) | Russian Trusted Sub CA (2024) | 2029-07-19 | `2155785036C900DBB5F1BB2A1569C80C55595BD6BF94867A29BBDDBC7D88A3F2` |

The [official root](https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt) matches Russian_Trusted_Root_CA.cer. The intermediate from Russian_Trusted_Sub_CA_2024.cer verifies against that root and matches the certificate served by MOEX. See the [MOEX certificate instructions](https://www.moex.com/kak-sohranit-dostup-k-servisam-birzhi). For updates use the [official certificate portal](https://www.gosuslugi.ru/crt). Verify the fingerprints and the issuer chain before replacing these files.

```sh
openssl x509 -in certs/moex-root.pem -noout -fingerprint -sha256
openssl x509 -in certs/moex-sub-2024.pem -noout -fingerprint -sha256
openssl verify -CAfile certs/moex-root.pem certs/moex-sub-2024.pem
```
