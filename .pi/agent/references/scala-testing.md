# Scala testing

## Unit tests

Use ScalaTest with `FreeSpec`. Do not use Cats Effect `IO` in unit tests. For code polymorphic in
`F[_]`, choose the simplest type that meets the code's requirements:

- `Id` for pure computations that do not need an error channel.
- `Either` for computations with typed errors.
- `Validated` for applicative error accumulation. If the code needs `Parallel` as well as
  sequential composition, use `Either` as `F` with its `Validated` counterpart for accumulation.
  In this case, `Parallel` does not imply concurrent execution.
- `SyncIO` when the code requires `Sync` and synchronous suspension is sufficient. Run it only
  at the ScalaTest test boundary.

If a test appears to require a richer effect, explain which capability it needs, which behavior
requires it, and why a simpler type cannot exercise that behavior. Propose a simpler design when
possible, such as separating a pure domain decision from the effectful workflow that uses it.
Do not add production parameters or abstractions solely to make a test possible. If the behavior
really requires `IO`, cover it with an integration test instead.

## Integration tests

Use Weaver Test for integration tests that run on `IO`. Keep them in a separate build module:
use a service-specific module such as `<service_name>_it` or a shared integration-test module
such as `call-quality-it` when the scenarios belong together.

### External systems

Prefer Weaver's `GlobalResource` for external systems shared across suites. Start test-owned
instances with Testcontainers and manage their startup and cleanup with Cats Effect `Resource`.
Share the instance or its connection settings, but keep test data isolated. If a suite can run
alone (for example, with `testOnly`), let it fall back to the same resource factory when the
shared resource is unavailable.

## Structured assertions

Use [Difflicious](https://github.com/jatcwang/difflicious) to compare complex structures so failures
show the fields or elements that differ.
