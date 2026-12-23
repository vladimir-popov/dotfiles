# Code refinements

Refined code does the same job with less design: fewer states that can be wrong, fewer concerns braided together, fewer properties resting on discipline. What it does without is nameable — a runtime check, a branch, a partial call, a parameter, a stored field, a duplicate definition, a dependency between components, or a convention the reader had to remember. Every type or abstraction earns its keep through a concrete requirement, a meaningful invariant, or complexity it removes elsewhere. Line count is not the measure.

The deepest refinement is in the model, not in the tidiness: a data model that excludes invalid states, one pass where a lesser design needs two, no module beyond what the job needs, a contract carried by signatures rather than repeated checks. Judge the net complexity across relevant system boundaries, not the strength of an isolated component against every theoretically possible input or state.

## Lenses

Each lens asks one question and names a different kind of complexity.

### Constraints

What freedom can we remove so fewer incorrect implementations are possible?

The more a piece of code can do, the less a reader can predict what it will do. Freedom at one level becomes a burden at the next. Pick the least powerful type, signature or abstraction that still does the job. Establish invariants at the boundary that owns them and preserve them downstream where practical.

Distinguish states permitted by a local representation from states reachable under the actual system contract. Inspect callers, execution paths, lifecycle constraints and system boundaries before deciding that a state needs protection. A verified upstream guarantee can make a local check redundant; an assumption about current callers does not narrow a public contract. Unknown reachability is not evidence of impossibility.

Prefer constraints that remove meaningful obligations from consumers. Do not introduce a stronger representation merely to restate a guarantee already established at an appropriate boundary when doing so adds more complexity than it removes. A reachable invalid state is a defect when it violates the contract; an unsupported hypothetical scenario is not a requirement.

### Simplicity

Which independent concerns have become entangled? Can they be understood separately?

Two concerns are entangled when a reader cannot reason about one without understanding the other. Separate files do not fix shared state, coupled flags or conventions. Judge the running artifact, not how pleasant the code was to write.

In refined code, a question about one concern is answered without another concern's implementation. Unrefined code defines one concept twice, keeps caches and side maps apart from the data they describe, weaves fast paths into logic, stores fields that could be derived, threads state through code that only needs a value, and encodes in conditionals decisions made elsewhere.

Prefer a local solution when it keeps a responsibility local. Extract an abstraction when it establishes a useful boundary, removes a repeated rule, or makes independent concerns easier to change. Do not generalize for hypothetical consumers or move complexity into another component merely to make the current one look simpler.

### Parametricity

What does the type actually guarantee, and what still depends on implementation discipline?

Read a type as a theorem. In a pure, total parametric setting, a function from a list of `A` to a list of `A`, for any `A`, cannot inspect or manufacture elements of `A`; it can only select, repeat or reorder them. Mapping a function over the input before or after calling it therefore gives the same result. Casts, runtime type tests, exceptions and side effects can weaken such guarantees.

Prefer signatures that express meaningful constraints and expose only the capabilities the implementation needs. Generality is useful when it establishes a property or serves an actual consumer, not merely because a more abstract signature is possible. Unnamed tuples whose order matters, strings standing for closed sets, and invariants maintained by convention are opportunities for refinement when a better representation reduces real complexity.

## Rules

### Prefer total operations

Prefer operations defined for every input allowed by their contract. Partial calls — taking the first element of a potentially empty list, unchecked optional-value extraction, throwing lookups, casts, or incomplete matches — require a justification that their preconditions hold.

Carry meaningful invariants in types when doing so eliminates checks, prevents mistakes, or clarifies a contract. When an established invariant already makes a partial operation safe, weigh the cost of expressing that invariant locally against the complexity it removes across the system. Prefer a straightforward total alternative when available; do not introduce a new abstraction solely to restate an existing guarantee.

Never rely on an unverified precondition or on current callers behaving correctly when the contract permits other inputs. Validate independently supplied data at the appropriate boundary. Performance exceptions require an established invariant and evidence of meaningful cost.

### Explicit signatures

Every top-level function declares its parameter and return types; every field declares its type. In languages with optional type annotations, keep these contracts explicit.

Prefer type inference for local values and nested helpers when the inferred types preserve the intended constraints. Add explicit annotations where inference is unavailable, loses constraints, or permits unintended widening.

Required annotations state the contract to readers and the compiler. Inside implementations, annotate only to enforce a constraint or clarify an otherwise unclear type.

### Make invalid states unrepresentable

Parse, don't validate: when a boundary establishes an invariant that downstream code relies on, prefer a representation that preserves the proof rather than repeated checks whose results are discarded. Invalid input should be rejected at the owning boundary or flow through the existing mechanism that handles its kind — one cause, one mechanism.

A downstream guard may indicate that an invariant belongs in the model. Investigate where the invariant is established, who depends on it, and whether a stronger representation reduces overall complexity. A local branch is preferable when it expresses a legitimate case directly and a stronger model would introduce more complexity than it removes.

Do not confuse valid exceptional outcomes with invalid states. A failure, absence or conflict may be part of the domain contract and should be represented or handled accordingly. Do not weaken required correctness, security, reliability or boundary validation in pursuit of simplicity.

### Keep test-only seams out of the domain model

Add a type, wrapper or parameter only if it represents a domain concept, expresses a caller's choice, enforces an invariant, or isolates a real production dependency. A single-method interface can be appropriate at such a boundary, but the ability to substitute a mock is not a reason to introduce one. Do not add flags, callbacks or overrides to domain APIs solely to drive a test scenario.

Test behavior through existing contracts. If a scenario is hard to reach, check whether that exposes a real design problem. If not, use a higher-level test when practical or leave that scenario without a dedicated test rather than adding an abstraction or widening a contract solely for coverage.

### Hot paths stay fast

Code that runs per request, per entity, per item or per field does no more work per call than the job needs. The smells: an allocation the job never asked for, a scan doing a lookup's job, two passes doing one pass's work, a fast path missing where one belongs. Do not introduce caching, concurrency or specialized paths without a concrete performance need.

### Style

Code reads like its neighbors: the project's formatter, import style, naming and idioms. A comment belongs only where the code alone would mislead; a comment that restates a name says nothing. A doc comment states the contract the signature cannot, in the project's doc-comment conventions.

