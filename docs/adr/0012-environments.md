# Separate staging and production environments

DormDeal requires an isolated staging environment for development and integration tests. The public edition uses example identifiers only. Create your own CloudBase environment, use MySQL as the business source of truth, and use your own authorized mini program AppID. Specify the intended environment explicitly for every deployment.

A development environment is not a production environment. Before enabling real users or processing sensitive campus records, complete independent authentication, permissions, deployment and recovery acceptance checks. The original operator's accounts, deployment records and historical environment details are not included.

See [public setup](../public-setup.md) and [ADR-016](0016-mysql-business-db.md).
