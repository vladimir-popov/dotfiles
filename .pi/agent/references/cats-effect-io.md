# Cats Effect IO (Scala)

## Quick start

- Represent side effects and sources of non-determinism as effect values.
- Suspend each side-effectful call, not a precomputed result. `Instant.now()`, random/UUID generation, environment reads, and mutable allocation whose identity or mutation can escape belong inside `IO(...)`, `Sync[F].delay`, `Clock`, `Random`, or an effectful factory.
- Initialize shared mutable state through `IO`/`F`/`Resource` factories and pass the resulting reference or service around. Do not hide effects in constructors, top-level vals, or default arguments.
- Prefer `IO.interruptible` (or `Sync[F].interruptible`) for Java blocking use-phase calls when interruption is safe; use `blocking` for acquisition, finalizers, and operations that must not be interrupted.
- Use `Resource` to acquire/release resources and `IOApp` for program entry points.
- Prefer structured concurrency (`parTraverse`, `parMapN`, `background`, `Supervisor`) over manual fiber management.
- Let the runtime execute `IO`; for interop with non-Cats-Effect callback APIs, use `Dispatcher`.

## Workflow

1. Identify every side effect and non-deterministic value, including time, random values, escaping mutable state, and shared-state reads/writes.
2. Prefer a polymorphic `F[_]`. For domain APIs, see
   [Functional domain design](functional-domain-design.md).
3. Wrap side-effectful code using `IO(...)`, `IO.interruptible`, `IO.blocking`, `IO.async`, or the corresponding typeclass operation.
4. Move initialization of stateful services into `create`/`resource` factories returning `F[A]` or `Resource[F, A]`.
5. Compose effects with `flatMap`/for-comprehensions and collection combinators (`traverse`, `parTraverse`).
6. Use concurrency primitives (`Ref`, `Deferred`, `Queue`, `Semaphore`, `Supervisor`) and structured concurrency to avoid fiber leaks.
7. Keep effect execution at boundaries (`IOApp`, framework runtime); for callback-style interop, bridge with `Dispatcher`.

## Side-effect rules

- Make effects explicit in function signatures and require only the capabilities the code uses.
- Side effects include all non-determinism (call sites are not referentially transparent):
  - Any I/O (files, sockets, console, databases).
  - `Instant.now()`, `System.currentTimeMillis()`, `Random.nextInt()`, `UUID.randomUUID()`.
  - Reads from environment variables, system properties, clocks, random sources, or shared mutable state.
  - Allocating or returning mutable structures when identity or mutation can escape (`Array`, `mutable.Map`, Java collections, `AtomicReference`, caches).
- Private local mutation is acceptable in pure functions when the mutable state is locally allocated, does not escape, and produces no observable side effects.

## Blocking I/O rules

- Prefer `IO.interruptible`/`Sync[F].interruptible` for blocking use-phase operations when thread interruption is compatible with resource ownership and lifecycle. Use `blocking` when interruption could invalidate a shared resource or affect unrelated operations.
- Do not require a proof that every Java API honors interruption before using `interruptible`; some APIs still ignore interruption, so add a resource-specific cancellation protocol when cancellation responsiveness matters and testing shows interruption is not enough.
- Use `IO.blocking`/`Sync[F].blocking` for acquisition, cleanup, and disposal (`Closeable#close`, `AutoCloseable#close`), where attempted interruption can leave lifecycle state ambiguous.

## Output expectations

- Keep effects as values; do not execute effects in constructors or top-level vals.
- When adding or changing Scala examples, update and compile the project's representative example checks where available.

## Execution and test rules

- Do not call `IO.unsafeRun*` or import `cats.effect.unsafe.implicits.global` in app code or tests.
- If interop requires running effects from non-Cats-Effect callbacks, use `Dispatcher`.
- Follow [Scala testing](scala-testing.md) for unit-test effect choices and integration-test setup.
  Return `IO` to the integration-test framework rather than running it manually.
- Avoid real sleeps in tests. For `IO` timing behavior, prefer virtual time with `TestControl`.
