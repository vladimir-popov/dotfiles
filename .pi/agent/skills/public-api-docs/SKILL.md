---
name: public-api-docs
description: Write clear, idiomatic documentation for type and module declarations at any visibility, and for public and package-private functions and other members, when generating or modifying code.
---

# Document types, modules, and APIs

When generating or modifying code, add or update documentation for every class,
interface, object, trait, enum, type alias, module, and similar declaration
introduced or changed by the work, regardless of visibility. This includes
private and nested declarations, such as a private Scala object or a private
nested Java class.

For functions, methods, and other members introduced or changed by the work,
document public and package-private members. Include members accessible to
package peers through modifiers such as Scala’s `private[packageName]` and
Java’s package-private access.

Use the documentation convention and syntax idiomatic to the implementation
language and project. Follow nearby examples when available. Write the
documentation in the language used by the surrounding source documentation; if
there is no clear convention, use the language of the codebase's existing
comments.

Start with one sentence that states the entity’s purpose or the effect a caller
can expect. A simple API may need only that sentence. Add a short paragraph,
a few bullets, or idiomatic documentation tags when the caller needs more
information to use it correctly.

For each function or method covered by this skill, document every parameter and
the return value using the project’s documentation conventions. Explain each parameter’s role
and any relevant units, defaults, or accepted values. Describe what the return
value represents and when the caller can expect an empty result, a sentinel
value, or an error result. Keep these descriptions brief when the contract is
straightforward. For `Unit` or `void` methods, describe the effect of the call
and omit a return tag.

Explain behavior a caller would otherwise have to discover in the
implementation. Cover relevant state changes, failure behavior, and guarantees
on retries. If an important condition changes the outcome, state both the
condition and what happens.

For type and module declarations, explain what they represent and how callers
are expected to use them. Describe ownership, lifecycle, or usage
constraints where they affect how callers create, share, or dispose of an
instance. Add a short example when it makes a common usage pattern or required
call order clearer.

Before finishing, read the signature and documentation together. Add any missing
detail whose absence could lead to incorrect use. Remove wording that merely
repeats the signature. Use the surrounding code’s documentation style and
describe only behavior supported by the implementation or its contract.

When changing an existing entity covered by this skill, update stale
documentation to match the new behavior. Avoid duplicating information already
clear from the name, type signature, or nearby docs. Preserve project-specific
style and do not invent guarantees or behavior.
