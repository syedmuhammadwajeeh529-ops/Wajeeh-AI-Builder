# Wajeeh Codes SDK

This is the initial JavaScript client foundation, not a deployed cloud service. The SDK exposes a proposed HTTP contract; a compatible backend must be implemented before requests can succeed.

Use `createClient({ baseUrl })` and `client.entities.of("Product").list()`. The base URL must point to the application's API. The client also supports create, get, update and delete. Requests use browser credentials when applicable. A backend must enforce authentication, authorization and validation independently.

The same ES module can be copied into a plain HTML project or installed as a local package in a package-manager project. The package is private and has not been published. No generator or export integration is enabled yet.
