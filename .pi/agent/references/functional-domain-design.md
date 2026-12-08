# Functional domain design

## Organize packages by domain

Group related data types and operations in packages named for the domain they serve, rather than
scattering them across generic `models`, `factories`, or `codecs` packages.

- The business domain describes what the project is responsible for. It can include concepts such
  as reports, calls, metrics, or users, but it can also be highly technical. A concept does not
  have to be user-facing to belong to the business domain.
- An infrastructure domain describes a mechanism the project uses to carry out its responsibilities.
  For example, a Kafka package can own consumer and producer factories and Kafka-specific codecs.
  A ClickHouse package can own table row types and database access operations. A table row models
  a storage format; it does not have to double as a business domain type.

## Keep data and operations separate

Use ADTs and case classes to represent domain data, states, and outcomes. Together with the
operations over them, these types define the domain algebra.

Keep operations in the domain's object or trait, even when they are pure. Limit methods on case
classes to simple, getter-like values derived from their own fields. Keep domain decisions,
transformations, and workflows out of case classes.

## Choose an object or a trait

Use an `object` when callers can use the operations directly and do not need an implementation-
independent contract. For example, `object Kafka` can expose `createConsumer` and `createProducer`
without a matching `trait Kafka`.

Use a trait when callers need to work through a contract independently of the implementation. Do
not introduce a trait solely to substitute a mock in tests. Put factories for concrete
implementations in the trait's companion object and return the trait type.

## Choose the effect after defining the contract

Keep pure domain rules pure. In Cats Effect, describe effectful trait operations in tagless-final
style. Prefer `F[_]` with the smallest capabilities needed by the implementation, and keep
implementation-only capability constraints out of the algebra's contract.

Use an effectful factory when initialization performs effects. Return `Resource` when the factory
acquires resources that need to be released.
