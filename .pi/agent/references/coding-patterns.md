# Code review antipatterns

Use these patterns as review cues, not hard rules. Documented repository standards take
precedence, and reviewers should not repeat issues already enforced by tooling. Before raising a
finding, check the local contract and explain the impact in the actual change. A clearer name
alone may be optional; fragile parsing, an unstable contract, or a misleading test can justify
a finding when there is evidence.

## Naming and readability

### Mysterious Name / Thesaurus-Oriented Naming

- **What to look for:** A name that hides what a value or operation is, or invents a term for an
  existing concept.
- **What to verify:** Does the new term distinguish a real concept in this codebase?
- **Example:** A new name obscures that a value is an ordinary connection.
- **Possible fix:** Use the term already used by the domain and nearby code. If no accurate name
  fits, reconsider what the abstraction is responsible for.

### Pinching Keystrokes

- **What to look for:** Arbitrary shorthand in names or imports.
- **What to verify:** Does the abbreviation follow a recognized convention or resolve a conflict?
- **Example:** A standard library import has an arbitrary single-letter alias.
- **Possible fix:** Use the ordinary name unless the shorthand serves a concrete purpose.

## Abstractions and ownership

### MacGyver Class

- **What to look for:** A new wrapper that bundles mechanisms without owning how they are used.
- **What to verify:** Does the abstraction enforce a useful invariant or duplicate a mechanism
  the project already has?
- **Example:** A wrapper stores a connection and a mutex, but callers still decide when to lock.
- **Possible fix:** Keep synchronization with the operation that needs it, or reuse an existing
  abstraction with clear ownership.

### Feature Envy

- **What to look for:** A method that relies more on another object's data than on its own.
- **What to verify:** Does the operation naturally belong with that data?
- **Possible fix:** Move the method to the object that owns the data it works with.

### Message Chains

- **What to look for:** A caller navigating a long chain such as `a.b().c().d()`.
- **What to verify:** Does the caller need to know the structure of the intermediate objects?
- **Possible fix:** Expose an operation on the first object that hides the navigation.

### Middle Man

- **What to look for:** A class or function that mostly delegates to another one.
- **What to verify:** Does the indirection provide a useful boundary or behavior callers rely on?
- **Possible fix:** Remove the intermediary and call the target directly if it adds no value.

### Refused Bequest

- **What to look for:** A subclass or implementation that ignores or overrides most of what it
  inherits.
- **What to verify:** Can callers use it through the parent contract without special treatment?
- **Possible fix:** Replace inheritance with composition if only part of the behavior is needed.

### Speculative Generality

- **What to look for:** Abstractions, parameters, or hooks introduced for hypothetical needs.
- **What to verify:** Is there a current requirement or consumer for the added flexibility?
- **Possible fix:** Remove unused extension points and inline abstractions until a real need
  appears.

### Disposable Reusable {Closure,Struct,Interface}

- **What to look for:** A reusable-looking abstraction with one use.
- **What to verify:** Does it clarify intent, isolate a boundary, or enforce an invariant?
- **Example:** A local closure simply forwards its only caller's argument.
- **Possible fix:** Inline the call when that makes control flow easier to trace.

### Load-bearing Façade

- **What to look for:** A superseded path kept alive by setup code, fixtures, or remaining callers.
- **What to verify:** Who still uses the old path, and what behavior depends on it?
- **Example:** Only fixtures use the previous snapshot builder; production uses the current one.
- **Possible fix:** Exercise the current builder with independently specified expectations. Remove
  obsolete setup, such as cache initialization, once all consumers are gone.

## Duplication and change locality

### Duplicated Code

- **What to look for:** The same logic shape appearing in more than one hunk or file.
- **What to verify:** Do the copies encode the same rule and need to change together?
- **Possible fix:** Extract the shared logic and call it from both sites.

### Repeated Switches

- **What to look for:** Repeated `switch` or `if` cascades over the same type.
- **What to verify:** Do new variants require updating the same cases in multiple places?
- **Possible fix:** Use polymorphism or a shared dispatch table where the dispatch rule is the same.

### Shotgun Surgery

- **What to look for:** One logical change that requires scattered edits across many files.
- **What to verify:** Are the edits scattered because the same responsibility is split up?
- **Possible fix:** Gather the parts that change together into one module.

### Divergent Change

- **What to look for:** One module edited for several unrelated reasons.
- **What to verify:** Do those responsibilities change independently?
- **Possible fix:** Split the module along those responsibilities.

## Data, contracts, and persistence

### Data Clumps

- **What to look for:** The same few fields or parameters repeatedly passed together.
- **What to verify:** Do they form a concept with a recognizable purpose or invariant?
- **Possible fix:** Bundle them into a type and pass that type instead.

### Primitive Obsession

- **What to look for:** Raw primitives or strings standing in for domain concepts.
- **What to verify:** Would a dedicated type prevent mix-ups or express a useful invariant?
- **Possible fix:** Give the concept its own small type where the distinction matters.

### Sneaky Dict Side Dish

- **What to look for:** Callers unpacking unnamed tuple positions or reading untyped extra fields.
- **What to verify:** Do callers treat those values as part of the contract?
- **Example:** A caller branches on a flag in a result's metadata map.
- **Possible fix:** Model the flag as a named field or outcome if callers rely on it.

### Validate, Don’t Parse

- **What to look for:** A consumer relying on an invariant not expressed by its input, or rechecking
  an invariant the producer already establishes.
- **What to verify:** Where is the invariant established, and which consumers depend on it?
- **Example:** A search takes a raw list immediately after a local sorting step.
- **Possible fix:** Remove the redundant check if the producer guarantees order. For independently
  supplied data, establish the invariant at the boundary and carry it in the representation where
  practical.

### Parsing XML with Regexes

- **What to look for:** Ad hoc string manipulation used to parse a structured format.
- **What to verify:** Does it handle the inputs allowed by the format, including escaping?
- **Example:** A regex extracts a JSON string but mishandles escaped quotes.
- **Possible fix:** Parse at the appropriate data boundary with the project's codec or parser.

### Unused persisted state

- **What to look for:** A stored field that is read only to update or persist it again.
- **What to verify:** Does any decision, recovery step, or external contract depend on it?
- **Example:** Per-entity offsets only advance and get written back; replay uses the partition
  checkpoint.
- **Possible fix:** Remove the redundant field from the model while keeping old records readable.

## Tests

### Paranoia-Driven Tests

- **What to look for:** Assertions that reject arbitrary outcomes rather than check a requirement.
- **What to verify:** Which reachable regression would make the assertion fail?
- **Example:** A test checks only that the total differs from an arbitrary value.
- **Possible fix:** Assert the expected total or an invariant callers require.

### Insanity-Driven Tests

- **What to look for:** Tests that pin incidental implementation details.
- **What to verify:** Is the implementation detail part of a contract?
- **Example:** A test pins an informational log line after a successful request.
- **Possible fix:** Assert the result unless operations depend on the message or event.

### Vacuous assertions

- **What to look for:** Assertions that check all matching items without checking that required
  items were found.
- **What to verify:** Would the assertion pass if a required item disappeared?
- **Example:** A test uses `flatMap` to find a required leg in each snapshot, then `forall` to check
  its quality.
- **Possible fix:** Assert that each snapshot contains the leg and that its quality satisfies the
  contract.
