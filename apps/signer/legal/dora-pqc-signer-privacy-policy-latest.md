# Dora PQC Signer Privacy Policy

**Last updated: December 13, 2026**

This privacy policy ("Privacy Policy") describes Your privacy rights and explains how **Matsushiba Factory, Inc.** ("the Company", "We", "Us", or "Our") handles, processes, maintains, and discloses information when You install, access, or use the **Dora PQC Signer** browser extension and related signer functionality (the "Extension" or the "Services").

This Privacy Policy does not apply to information collected by (a) Us offline, or (b) any third party, including through third-party wallets (such as Keplr), external websites, browser platforms (such as Google Chrome), or any other application or content that may interact with, link to, or be accessible through the Services.

Please read this Privacy Policy carefully to understand Our policies and practices regarding Your information. This Privacy Policy explains how We handle information when You use the Services. If You do not agree with Our policies and practices, do not install, access, or use the Services. This Privacy Policy may change from time to time (see *Changes to This Privacy Policy*).

---

## Definitions

The capitalized words shall have the following meanings as used in this Privacy Policy, whether they appear in singular or in plural:

a. **Company** (referred to as either "the Company", "We", "Us", or "Our" in this Privacy Policy) means **Matsushiba Factory, Inc.**

b. **Device** means any computer or device on which You install, access, or use the Extension.

c. **Extension** or **Services** means the **Dora PQC Signer** browser extension, which provides non-custodial post-quantum cryptographic (PQC) second-factor signing—supporting ML-DSA and additional post-quantum signature algorithms introduced over time—for accounts on Dora Vota blockchain networks (including Dora Vota Mainnet and Dora Vota Testnet).

d. **Personal Data** means any information relating to an identified or identifiable natural person (i.e., a person who can be identified, directly or indirectly, in particular by reference to an identifier such as a name, an identification number, location data, an online identifier, or to one or more factors specific to the physical, physiological, genetic, mental, economic, cultural, or social identity of that natural person) or that is protected as personal data or personal information under laws that apply to Us.

e. **Service Provider** means any natural or legal person who processes data on behalf of the Company or provides technical infrastructure (such as hosting, content delivery, or public blockchain node infrastructure) used to operate or support the Services.

f. **Technical Network Data** means standard network transport metadata inherently transmitted when a browser communicates over HTTPS with public Dora Vota REST or RPC endpoints (such as IP address, timestamps, and standard HTTP headers).

g. **You** means the individual installing, accessing, or using the Services, or the company or other legal entity on behalf of which such individual is accessing or using the Services, as applicable.

---

## Children's Privacy

The Services are not intended for anyone under 18 years of age (or the age of majority in their jurisdiction, if higher). We do not knowingly collect Personal Data from anyone under 18. If We learn that We have collected Personal Data from someone under 18, We will delete it to the extent it is held by Us. If You believe We might have such information, please contact Us at **vota-validators@dorafactory.org**.

---

## Collecting, Processing, and Using Information

Dora PQC Signer is designed as a non-custodial, local-first signing tool that minimizes the collection and processing of Personal Data wherever possible.

### 1. Information Stored Locally on Your Device Only

The Extension uses Chrome's local storage (`chrome.storage.local` and extension-scoped `localStorage`) strictly to provide core PQC signing functionality. The following information is stored **exclusively on Your local Device** and is **not** transmitted to Our servers:

- **Encrypted Signing Key Vaults:** Your post-quantum signing private keys (across supported PQC algorithms, including ML-DSA and future supported PQC schemes), encrypted locally with Your chosen signer password.
- **Signer Password:** Used solely for local encryption and unlocking (with automatic locking after 5 minutes of inactivity). It is never stored in plaintext and never leaves Your browser.
- **Backup Files:** Local signing and recovery backup files are generated, parsed, and verified locally on Your Device. Recovery private keys are intended for offline storage by You and are not retained in the Extension's storage after setup verification.
- **Local Account Metadata & Preferences:** Public wallet addresses (`dora1...`), network identifiers (Mainnet / Testnet), algorithm metadata, optional local account aliases, backup verification state, authorized Explorer connection grants, and interface preferences (display language, including local reading of browser language settings for initial display).
- **Legal Agreement Records:** We store the version numbers and cryptographic hashes of the Terms of Use and Privacy Policy, along with the dates and times when You checked the agreement box and confirmed Your acceptance. These records, including those for previously accepted versions, are stored locally on Your Device and are not transmitted to Our servers.
- **Clipboard Copy Actions:** Only when You explicitly click to copy a public address or key fingerprint does the Extension write that text to Your clipboard. The Extension does not read Your clipboard.

### 2. Information Transmitted When Using the Extension

The Extension does not include third-party advertising trackers, behavioral analytics SDKs, cookies, or web beacons, and does not monitor or collect Your general browsing history. External communications are strictly scoped in the Extension's manifest to official Dora Vota endpoints under `dorafactory.org`:

- **Authorized Dora Vota Explorer Web Applications (`dorafactory.org`, Mainnet and/or Testnet):** Only when You explicitly review and approve a connection, key-rotation, or signing request in the Extension, the Extension returns Your public wallet address (`dora1...`), public PQC keys and key fingerprints, key-ownership proofs, and the cryptographic PQC signature for the transaction You approved.
- **Public Dora Vota Blockchain Nodes (REST and RPC Endpoints under `dorafactory.org`, Mainnet and/or Testnet):** To verify on-chain account status, PQC policy, registered keys, chain synchronization, and fee estimates before signing, the Extension transmits public wallet addresses (`dora1...`), public keys, key-ownership or rotation proofs, and unsigned transaction simulation payloads.
- **Technical Network Data:** Standard HTTPS requests sent from Your browser to public Dora Vota REST or RPC endpoints inherently carry standard transport metadata (such as IP address and HTTP headers), which may be processed transiently by hosting, CDN, or node infrastructure for routing, availability, and security/anti-abuse purposes. The Extension itself does not log or store IP addresses.
- **Voluntary Communications:** If You voluntarily email Us for support or inquiries, We receive the email address and information You choose to provide.

### 3. Browser Permissions

The Extension requests only the minimal Chrome permissions required for its core functionality:

- **`storage`:** To store encrypted signing key vaults, site connection grants, local account labels, and UI preferences locally on Your Device.
- **Scoped Host Permissions (`dorafactory.org` Explorer, REST, and RPC endpoints):** Strictly limited to communicating with authorized Dora Vota Explorer pages and public Dora Vota blockchain nodes, and managing active approval window lifecycles (such as cancelling an open approval if the requesting Explorer tab navigates away or closes).

### 4. Sensitive Data Notice and Blockchain Limitations

Dora PQC Signer is **not** designed to collect government-issued identifiers, financial or payment account numbers, biometric data, browsing history, or other sensitive personal characteristics. Users should not submit such information through the Services or in communications. If You do, We will delete it where practical.

Please also note the following inherent limitations:

- Certain technical metadata may still be generated transiently in connection with public network access, infrastructure security, compliance, and technical operations.
- **Blockchain data is inherently public and immutable** and persists indefinitely beyond the Company's control. Public addresses, public PQC keys, proofs, and signed transactions broadcast to Dora Vota Mainnet or Testnet are publicly visible and cannot be altered or deleted by the Company or by uninstalling the Extension.
- Absolute anonymity cannot be guaranteed, particularly where users interact with public blockchains, third-party wallets or websites, or where disclosure is required by law.
- By using the Services, You acknowledge and accept these limitations.

---

## Use of Your Information

To the extent the Company processes any information in connection with the Services, the Company may use it for the following purposes:

a. To provide, maintain, and operate the Services and associated public Dora Vota node infrastructure, including monitoring service availability, security, and abuse prevention.

b. To respond to and manage Your voluntary support or privacy inquiries.

c. To comply with any court order, law, regulation, investigation, subpoena, or other valid legal process or governmental request, in accordance with applicable law.

d. To enforce or apply the [Dora PQC Signer Terms of Use](./dora-pqc-signer-terms-of-use-latest.md) and other applicable agreements.

e. To protect the rights, property, security, or safety of the Company, Our users, or others.

f. For business transfers: to evaluate or conduct a merger, divestiture, restructuring, reorganization, dissolution, or other sale or transfer of some or all of Our assets.

Our use of information received through the Extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. We do not sell user data or use or transfer it for personalized advertising, creditworthiness, or lending purposes.

---

## Disclosure of Your Information

We may share or disclose information only in the following situations:

a. **As Directed by You:** With authorized Dora Vota Explorer web applications and public Dora Vota blockchain nodes (`dorafactory.org`) when You initiate or approve account connection, state verification, fee simulation, key rotation, or transaction signing.

b. **With Infrastructure Service Providers:** With hosting, CDN, security, or node infrastructure Service Providers strictly as necessary to route requests, maintain uptime, and protect against malicious traffic.

c. **For Business Transfers:** In connection with, or during negotiations of, any merger, sale of Company assets, financing, or acquisition of all or a portion of Our business or assets to another entity.

d. **With Affiliates:** With Our parent company, subsidiaries, or entities under common control with Us, in which case such affiliates will be required to honor this Privacy Policy.

e. **For Compliance and Legal Purposes:** To comply with any court order, law, or legal process (including governmental or regulatory requests); to enforce the [Dora PQC Signer Terms of Use](./dora-pqc-signer-terms-of-use-latest.md); to exercise or defend legal claims; to prevent or investigate possible wrongdoing; or to protect the rights, property, or safety of the Company or others. Because the Company does not possess or store Your private keys, signer passwords, recovery backup files, or local Extension vaults, We cannot access, recover, or produce them.

f. **With Your Consent:** For any other purpose disclosed to You with Your consent.

---

## Transfer of Your Personal Data

The Services and public Dora Vota infrastructure operate globally. Any information processed by Us or Our infrastructure Service Providers (such as voluntary support emails or transient Technical Network Data) may be transferred to, processed, and maintained on servers located outside of Your state, province, country, or other governmental jurisdiction where data protection laws may differ from those in Your jurisdiction. Where required by law, We use appropriate safeguards for such transfers, such as the EU Standard Contractual Clauses.

---

## Your Rights

We are committed to providing You rights regarding Your Personal Data held by Us to the extent required by applicable law. Depending on Your jurisdiction, this may include the right to know, access, correct, delete, restrict, or object to certain processing of Your Personal Data.

Because Extension vaults, keys, grants, and preferences are stored solely on Your local Device, You can directly manage or delete them at any time by disconnecting websites, removing accounts inside the Extension's Settings, or uninstalling the Extension from Chrome. Please note that deletion or modification rights cannot apply to public, immutable data recorded on Dora Vota blockchains.

To submit a privacy request regarding information held by Us (such as support emails), please email **vota-validators@dorafactory.org**. We will respond to the extent and within the time required by applicable law and reserve the right to refuse or deny a request in whole or in part as permitted by law. We may request specific information from You to verify Your identity (or an authorized agent's authority) before processing a request.

Additional jurisdiction-specific notices for EU/UK residents, California residents, Nevada residents, and other US state residents are set forth below.

---

## Retention of Your Information

a. **Local Extension Data:** Account-specific data is stored solely on Your Device until You remove the corresponding account, clear the Extension's local storage, or uninstall the Extension. Removing an account does not delete Your legal agreement acceptance records. These records, including those for previously accepted versions, remain on Your Device until You clear the Extension's local storage or uninstall the Extension.

b. **Company-Held Records:** To the extent We receive any Personal Data (such as voluntary support communications) or transient Technical Network Data on public infrastructure, We retain it only for as long as reasonably necessary for operational, security, legal compliance, dispute resolution, or enforcement purposes, and may retain records longer if required by law or in connection with a complaint or potential legal claim. Node, reverse-proxy, CDN, and hosting access logs are kept for up to 30 days, unless needed longer to investigate a security incident or meet a legal obligation.

---

## Security and Self-Custody Disclaimer

No method of transmission over the Internet or method of electronic storage is 100% secure. While We strive to use commercially reasonable technical and organizational measures, **We cannot and do not guarantee absolute security.**

Because Dora PQC Signer is a **non-custodial** tool, You are solely responsible for securing Your Device, maintaining the confidentiality of Your signer password, verifying transaction details before approval, and safeguarding Your offline signing and recovery backup files. **The Company cannot recover lost passwords, keys, or backups, and assumes no responsibility or liability for any loss of access, compromised device, unbacked-up key, or unauthorized transaction.**

---

## Third-Party Wallets, Websites, and Services

The Extension operates alongside independent third-party software and services (such as Keplr and Google Chrome) and may open or interact with websites not exclusively governed by this Privacy Policy. We have no control over and assume no responsibility for the content, security, privacy policies, or practices of any third-party wallets, platforms, websites, or services. We advise You to review the privacy policy of every third-party wallet or service You use.

---

## Changes to This Privacy Policy

We may update this Privacy Policy from time to time to reflect changes to the Extension, newly supported Dora Vota networks, additional post-quantum cryptographic algorithms, or legal requirements. We will post the updated Privacy Policy at this URL and revise the "Last updated" date at the top of this page. We will notify You of material changes within the Extension. Changes are effective when posted. Your continued installation or use of the Services after any changes are posted is deemed acceptance of those changes.

---

## Contact Us

If You have any questions about this Privacy Policy (including the EU-UK Notice or US notices below), You may contact Us at:

- **Company:** Matsushiba Factory, Inc.
- **Email:** vota-validators@dorafactory.org
- **Website:** https://dorafactory.org

---

## Notice to EU and UK Data Subjects

This "Notice to EU and UK Data Subjects" ("EU-UK Notice") applies solely to individuals located in the European Economic Area ("EEA") or the United Kingdom ("UK"). For purposes of this EU-UK Notice, **Matsushiba Factory, Inc.** is the controller of any Personal Data processed by Us. The registered office of the Company is located at **251 Little Falls Drive, Wilmington, Delaware 19808, United States**.

### Collection, Use, Disclosure, and Transfer of Personal Data

We process and transfer Personal Data only as described in this Privacy Policy and as permitted by applicable data protection laws.

### Legal Basis for Processing

Where We process Personal Data subject to the GDPR or UK GDPR (such as voluntary support communications or transient Technical Network Data on public infrastructure), Our legal basis depends on the context:

| Processing Purpose | Legal Basis |
| :--- | :--- |
| To provide the Services You request and respond to Your support inquiries | Performance of a contract with You |
| To provide and maintain the Services and public node endpoints; to respond to Your inquiries; for security, abuse/DDoS prevention, and legal compliance | Legitimate interests of the Company and users in operating secure, reliable infrastructure and responding to user requests (where not overridden by Your fundamental rights), or compliance with legal obligations |
| Where processing is based on Your consent | Your consent, which You may withdraw at any time by contacting **vota-validators@dorafactory.org** |

### Your Rights Under GDPR / UK GDPR

Subject to applicable law and technical limitations (including local-only storage and public blockchain immutability), You may request to: (a) access, (b) correct, (c) delete, (d) restrict processing of, (e) receive a portable copy of, or (f) object to Our processing of Personal Data held by Us, by emailing **vota-validators@dorafactory.org**. Applicable law may require or permit Us to decline a request, in which case We will provide an explanation subject to legal restrictions.

You also have the right to lodge a complaint with the Data Protection Authority in the EU Member State where You reside, work, or where an alleged infringement occurred, or in the UK with the Information Commissioner's Office (https://ico.org.uk).

---

## Notice to California Residents

If You are a California resident, You may have additional rights under California law:

- **California Shine the Light Law (Cal. Civ. Code § 1798.83):** We do not share Personal Data with unaffiliated third parties for their own direct marketing purposes.
- **California Consumer Privacy Act ("CCPA") Notice at Collection:** Over the past 12 months, in connection with the Extension, the Company has not collected personal profiles, KYC identifiers, payment card details, or browsing histories. The limited categories of information that may be processed transiently or voluntarily are: (i) public blockchain identifiers (wallet addresses and public PQC keys) when interacting with Dora Vota endpoints; (ii) transient internet/network transport metadata (IP address / HTTP headers) on public node/CDN infrastructure; and (iii) contact details You voluntarily include if You email support. See *Use of Your Information*, *Disclosure of Your Information*, and *Retention of Your Information* above for purposes, disclosures, and retention.
- **No Sale or Sharing:** We do not "sell" Personal Data as defined under California law, do not "share" Personal Data for cross-context behavioral advertising, do not collect sensitive Personal Data to infer characteristics about You, and do not use Automated Decisionmaking Technology ("ADMT") subject to CCPA opt-out rights.
- **California Rights:** Subject to applicable exceptions, You may request to know, access, delete, or correct Personal Data held by Us, and You have the right not to be discriminated against for exercising Your CCPA rights, by emailing **vota-validators@dorafactory.org**.

### Nevada

We do not engage in the "sale" of "covered information" for monetary consideration under Nevada law. Nevada residents may submit a preference to opt out of future sales by emailing **vota-validators@dorafactory.org**.

### US State Supplement

Depending on the US state in which You reside, and to the extent applicable to Personal Data held by Us, You may have rights under state privacy laws to confirm processing and access Personal Data, correct inaccuracies, request deletion, obtain a portable copy, opt out of targeted advertising/sale/profiling (which We do not conduct for the Extension), request disclosure categories, appeal a privacy request decision, or revoke consent, by contacting **vota-validators@dorafactory.org**.
