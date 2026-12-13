# Sprint 3.3 — AWS key-management evaluation plan (not executed)

**Status:** Plan for human review only. No AWS account, key, secret, role, or deployment was accessed or provisioned. No key-rotation or recovery operation is approved by this document.

## User-authorized evaluation candidate

- Provider candidate: **AWS KMS + AWS Secrets Manager**.
- Primary region requested for evaluation: **Europe (Frankfurt), `eu-central-1`**.
- Secondary/recovery region: **Europe (Ireland), `eu-west-1`**, only if documented recovery requirements and cost justify it.
- Required constraints: customer-managed symmetric KMS keys; envelope encryption; no plaintext key material in PostgreSQL; no production keys in `.env`, application config, or PostgreSQL; workload identity/short-lived IAM credentials rather than long-lived application access keys; evaluate denial, regional outage, rotation, recovery, and audit logging; separate key-administration/recovery permissions.
- Provider identity, actual access policy, pricing, regional behavior, recovery guarantees, and deployment availability remain **NOT VERIFIED** until an authorized non-production account/environment and official evidence are available. No production keys or credentials are authorized.

## Design questions that must be answered before implementation

1. **Envelope format.** The current `IntegrationCredentialKeyProvider` returns one raw 32-byte key per key ID. That is only an environment-backed bootstrap interface; it is not a KMS envelope-encryption adapter. Evaluate a KMS data-key design (including whether to use `GenerateDataKey`/`Decrypt`, what wrapped key material must accompany each credential envelope, and the minimum schema change) against a Secrets Manager retrieval design. Do not implement a fake AWS adapter or silently put raw key bytes in environment variables.
2. **Secrets Manager's role.** Decide whether it is needed for application configuration or another narrowly scoped secret, distinct from credential-encryption data keys. Record which IAM role can read which secret and why. Do not infer that storing a raw encryption key in Secrets Manager alone satisfies the requested KMS envelope-encryption control.
3. **Identity and permissions.** Verify how the selected deployment obtains short-lived AWS credentials using its workload identity. Define separate least-privilege roles for application cryptographic use, key administration, and recovery. Test that ordinary application identity cannot create/disable/delete keys or change the recovery policy, and that a missing/denied identity fails closed. Do not configure an identity provider or role during this evaluation.
4. **Region and recovery.** Verify official AWS documentation and the authorized account's actual configuration for key material, replica/recovery behavior, service availability, backup retention, and restore prerequisites in `eu-central-1` and (only if justified) `eu-west-1`. Do not assume that a key or secret is automatically usable in both regions.
5. **Pricing.** Obtain current official pricing for customer-managed keys, cryptographic requests, Secrets Manager secret storage and API requests, any replication/cross-region requests, audit logging, and relevant transfer/retention costs. Record the date, request-volume assumptions, currency, tax treatment, and estimated low/expected/high monthly cost. No numeric estimate is established by this plan.

## Proposed non-production drill — approval required after this plan is reviewed

1. Obtain an explicitly approved disposable AWS test account/project and a matching disposable PostgreSQL 17 environment. Use synthetic credentials only. Do not use the inspected Supabase project or production accounts.
2. Create test-only customer-managed symmetric key material and, if selected, a test secret. Configure only short-lived workload identity. Capture policy identifiers and audit events in the approved internal evidence store; do not put secret values or credentials in chat, this repository, command arguments, or logs.
3. Verify positive and negative access: the application test identity can perform only the approved data-key/secret operations; unauthorized identities and key-administration operations are denied. Check that denial does not expose credential values or leave an integration connection falsely authorized.
4. Exercise envelope creation, decryption, and a key rotation using synthetic data. Verify every old envelope remains recoverable until rewrapped, new writes use the new key version, old material is not retired prematurely, and PostgreSQL contains ciphertext/wrapped key identifiers only—not plaintext key bytes.
5. Perform a restore/recovery rehearsal from a disposable database backup using the documented recovery identity and region policy. Test a denied-key path and a simulated primary-region unavailability only through an approved test method. Confirm recovery or fail-closed behavior, then document cleanup and the remaining retention/WAL limitations.
6. Have the independent human reviewer inspect the plan, IAM/KMS/Secrets Manager policies, schema/adapter changes, logs, denial behavior, rotation race handling, and recovery evidence. The reviewer is not the authoring agent.
7. Record provider/account/environment (without credentials), exact commit SHA, test commands, test results, evidence links, reviewer approval, cost evidence, and limitations. Mark each gate separately; a CI-only test, mock, design document, or successful key API call is not a real rotation/recovery PASS.

## Stop conditions

Stop before provisioning or running a drill if the plan is not approved, there is no independent reviewer, the AWS account/region is not explicitly authorized, a test would touch production, the application requires a long-lived AWS key, a deny-path cannot be tested safely, or backup/recovery ownership is unclear. In those cases keep the relevant gate **NOT VERIFIED**.
