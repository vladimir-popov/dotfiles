# Scala testing

## Unit tests

Use ScalaTest with `FreeSpec`. Write tests in BDD style and give unit test suites the `Spec`
suffix. Prefer simpler effects over Cats Effect `IO` in unit tests. For code polymorphic in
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
Do not add production parameters or abstractions solely to make a test possible. If a unit test
really requires `IO`, use ScalaTest's `AsyncFreeSpec` with
`cats.effect.testing.scalatest.AsyncIOSpec` from the test dependency
`"org.typelevel" %% "cats-effect-testing-scalatest"`. Return the `IO` from the test instead
of running it manually. The need for `IO` alone does not make the test an integration test.

### Given / When / Then

Structure each unit test as three separate blocks in this order. Mark the start of each block
with its comment exactly once:

- `// given:` Set up the inputs, fixtures, and preconditions.
- `// when:` Perform the action whose behavior the test exercises.
- `// then:` Verify the observable result or effects.

Do not interleave setup, execution, and verification or repeat the markers. If a test needs
multiple independent action-and-verification sequences, split it into separate tests.

## ScalaTest matchers

In ScalaTest suites, use org.scalatest.matchers.should.Matchers and the most specific should matcher
for what the test checks. Do not use assert or reduce the check to a Boolean before matching (for
example, actual.contains(expected) shouldBe true). Matchers report the actual value and the
expectation, so failures are easier to diagnose.

- Exact value: actual shouldBe expected. For an Option, use result should contain (expected) to
  check presence and value, or result shouldBe None to check absence. To check the wrapped value
  with a more specific matcher, use OptionValues and result.value so a missing value fails the test
  with a useful diagnostic.
- Collections: use items should contain (expected) for membership, items should have size 2 for
  cardinality, and items shouldBe empty for emptiness. For exact contents, use items should contain
  theSameElementsInOrderAs expected when order matters, items should contain theSameElementsAs
  expected when order does not matter but duplicates do, or actualSet shouldBe expectedSet for exact
  set membership. Do not replace an exact-content check with a partial membership check or convert a
  sequence to a set if duplicates matter.
- Strings: use text should include (expected) or text should not include (unexpected) for substring
  checks. Use shouldBe if the full string is part of the expectation.

This applies to ScalaTest, not to Weaver Test's `expect` or the integration-test DSL's structured
comparisons.

## Integration tests

Keep integration tests in separate build modules: a service-specific module such as
`<service_name>_it`, or a shared module such as `call-quality-it` for related cross-service
scenarios.

### Service-local integration tests

Use Weaver Test with Cats Effect `IO`. Verify how a single service works with an external
system, typically a database. Do not write Kafka integration tests unless explicitly requested.

### Cross-service integration tests

Exercise real usage scenarios that span multiple services. Use real input data and verify the
observable output. Do not use these tests to cover edge cases; cover those at the
unit or service-local level instead.

### External systems

Prefer Weaver's `GlobalResource` for external systems shared across suites. Start test-owned
instances with Testcontainers and manage their startup and cleanup with Cats Effect `Resource`.
Share the instance or its connection settings, but keep test data isolated. If a suite can run
alone (for example, with `testOnly`), let it fall back to the same resource factory when the
shared resource is unavailable.

## Structured assertions

Use [Difflicious](https://github.com/jatcwang/difflicious) to compare complex structures so failures
show the fields or elements that differ.
