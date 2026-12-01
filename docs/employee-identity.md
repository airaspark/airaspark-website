# AiraSpark employee identity rollout

## Implemented in this repository

- Admin and delegated HR employee directory backed by the existing Firebase Admin Express server. Existing Admin, Staff, and Customer account records and role names remain in place.
- Permanent `AS-EMP-####` IDs are allocated in a server transaction and used as the employee document key. Profile edits do not accept an employee ID. Termination is a status change, not deletion.
- Employee profiles include name, photo URL, designation, department, official email, phone, joining date, manager, status, linked Firebase UID, permissions, and card version/reference. The Admin form can grant the explicit `employee.write` permission; the server verifies it against the employee record for HR requests.
- Direct browser reads and writes to `employees` and `identityCounters` are denied by Firestore rules. Requests use verified Firebase ID tokens; Admin authorization checks the `admins` collection, and HR authorization checks the active linked employee record.
- Front/back cards can be printed or saved as PDF. The back QR encodes an opaque card reference to the web scan route. It is not a password, token, or login credential. Reissue rotates the reference and makes the old QR invalid.
- The responsive physical-card scan route requires an authenticated session and a verified email matching the employee’s official email before it links the account. The mobile desktop-login scanner requests camera permission only after a tap, with paste/native-camera fallbacks. Desktop QR challenges expire after two minutes, bind to an HttpOnly same-site browser cookie, require an explicit mobile approve/reject action, and issue a one-use Firebase custom token after approval. Successful card scans and login decisions are written to `employeeLoginLogs`.
- Firebase Auth TOTP enrollment and six-digit sign-in challenge use the installed Firebase JS SDK. Ten random one-use recovery codes are stored server-side only as salted scrypt hashes; they can recover Admin/Staff portal-ID sign-in after the primary password. The employee device page lists registered sessions and revokes a selected app session; the browser signs out when it detects revocation. Setup secrets are held in memory only during enrollment and are not written to Firestore. Accounts with an enrolled MFA factor cannot use the legacy custom-token Login ID route; they must use Firebase email or Google sign-in and complete its MFA resolver.
- When an employee is marked terminated, the server disables the linked Firebase Auth user and revokes refresh tokens. An administrator must explicitly reactivate the Firebase Auth account separately if needed.

## Firebase and deployment setup

1. In Firebase Console for project `airaspark-website`, upgrade Firebase Authentication to Identity Platform and enable TOTP MFA. The Firebase web SDK and Admin SDK in this repository expose the required TOTP APIs; TOTP cannot be enrolled until the project feature is enabled. Follow the [Firebase TOTP MFA setup guide](https://firebase.google.com/docs/auth/web/totp-mfa).
2. Add the production employee portal host to Firebase Authentication’s authorized domains. Verify email sign-in and Google sign-in are enabled for accounts that need TOTP.
3. Ensure the existing Vercel API deployment has server-side Firebase Admin credentials configured (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`; optional storage bucket). Keep these values in deployment environment settings, never in source control. The new `/api/employees` endpoints run through the existing `api/index.js` Express deployment.
4. Review and deploy `firestore.rules` to `airaspark-website`; this code does not deploy rules or server changes. Confirm the deployed API reaches the same Firebase project.
5. Configure App Check before enforcing it: register the web app in Firebase Console → App Check, create a reCAPTCHA Enterprise key and add its **site key** to `VITE_FIREBASE_APPCHECK_RECAPTCHA_SITE_KEY`. Add `REQUIRE_APPCHECK=true` to the server environment only after the client is deployed with that key. Custom API verification is optional and gated by that server flag. Monitor metrics before enforcing App Check for Authentication, Firestore, and Storage. Firebase recommends monitoring before enforcement: [App Check for web with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider).

6. Configure Firestore TTL policies for `loginChallenges.expiresAt` and `employeeLoginRateLimits.expiresAt` to clean expired records. The API checks expiry and rate limits even before TTL cleanup is active.

## Remaining security boundaries

- Firebase refresh-token revocation is account-wide. AEIS stores individual browser sessions, checks them on employee API requests, and signs out the app after revocation. This does not invalidate that device’s Firebase token for legacy Firestore-backed portal routes outside the AEIS APIs. Full platform-wide per-device revocation requires session-bound Firestore authorization or moving those protected reads behind the server.
- Login history captures successful card scans, QR approvals/rejections, recovery-code use, TOTP sign-ins, and new session registration. It does not record every failed Firebase Authentication attempt.
- The server must be deployed to the existing Vercel API route, Firebase rules must be deployed, and Firestore TTL policies for `loginChallenges.expiresAt` and `employeeLoginRateLimits.expiresAt` should be configured. APIs enforce expiry and rate limits even before TTL cleanup is active.
- This repository has no test script or test suite configured.
