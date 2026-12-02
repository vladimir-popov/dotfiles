---
name: public-api-docs
description: Write concise, idiomatic documentation for public and package-private APIs when generating or modifying code. Use for functions, classes, modules, types, and similar entities in any language.
---

# Document public and package-private APIs

When generating or modifying code, add or update documentation for public and
package-private API entities introduced or changed by the work. Apply the same
standard to entities that are accessible within a package, even when their
visibility modifier contains `private`. For example, document a Scala class
such as `private[thread] final case class LegConnection` when `thread` is a
package, and document Java package-private classes and members. This rule does
not require API documentation for private implementation details that are not
accessible to package peers.

Use the documentation convention and syntax idiomatic to the implementation
language and project. Follow nearby examples when available. Write the
documentation in the language used by the surrounding source documentation; if
there is no clear convention, use the language of the codebase's existing
comments.

Keep each documentation block concise: normally 3–5 lines.

For functions and methods, explain what the function does and include key
implementation or behavioral details a caller or maintainer needs to know.
Document important inputs, outputs, side effects, errors, invariants, or edge
cases when relevant; do not restate an obvious signature line by line.

For classes, modules, interfaces, types, and similar entities, explain their
responsibility and intended purpose. Describe notable lifecycle, ownership, or
usage constraints when relevant.

When changing an existing entity covered by this skill, update stale
documentation to match the new behavior. Avoid duplicating information already
clear from the name, type signature, or nearby docs. Preserve project-specific
style and do not invent guarantees or behavior.
