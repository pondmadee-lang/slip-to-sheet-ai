# Native DOMException adapter

Google Auth currently pulls in node-fetch -> fetch-blob -> the deprecated
node-domexception shim. This npm override preserves its CommonJS export using
the native constructor in our supported Node 22 and Cloudflare workerd runtimes.
It does not change Google authentication or replace the fetch implementation.

Remove this adapter and the override when the upstream dependency chain stops
requiring node-domexception. Keep this directory in deployments: npm ci resolves
the file dependency from it.
