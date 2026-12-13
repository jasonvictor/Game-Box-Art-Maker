# Security Policy

## API Key Handling

- **Never commit `.env` or API keys** to version control (`.env` and `.env.local` are listed in `.gitignore`).
- Keys entered in the browser UI are stored only in your local browser `localStorage` and forwarded solely through the local `server.mjs` proxy (`127.0.0.1`) to official upstream APIs (`api/v2` on `steamgriddb.com`, `generativelanguage.googleapis.com`, or `api.openai.com`).
- The `/api/sgdb/image` proxy enforces an HTTPS hostname allowlist (`steamgriddb.com`, `steamstatic.com`, `akamaihd.net`) to prevent SSRF against arbitrary hosts.

## Reporting a Vulnerability

If you discover a security vulnerability, please open a private security advisory on GitHub rather than posting exploit details in a public issue.
