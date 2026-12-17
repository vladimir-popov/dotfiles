# Writing explanations

## Build a model the reader can use

Start where the reader's existing model stops being useful. Name the distinction or surprising behavior early, then give just enough context to understand it. Introduce each term before a later claim depends on it. Connect paragraphs by answering the question the previous one raises: what changes, what stays the same, and why that difference matters. A good endpoint is a new prediction the reader can make, not merely a list of components they can name.

Give the mechanism before drawing conclusions from it. A small concrete example can carry the same objects through a normal case and a boundary case, with the changed condition doing the explanatory work. For example, a page about queued jobs might follow one job through a retry to show why “accepted” and “completed” are different claims. The reader should not need to run the example to understand the distinction. An analogy is useful if it makes a relationship easier to reason about; name where it stops matching. Compare alternatives when their consequences explain a choice, not to fill a section. An observable advantage is not evidence that it motivated a design decision.

## Let form follow the argument

Use continuous technical prose for cause and effect. Prefer terms the reader will also see in the product. Use a heading when the argument changes direction or a reader needs to return to a section; use a list when its items can stand apart. Avoid repeated summaries, stock introductions, and ornamental emphasis. Aim for a direct voice without pep talk, invented anecdotes, or promotional claims.

Actively look for key ideas that become easier to grasp visually: component relationships, interaction sequences, data flows, lifecycle stages, state transitions, and layered concepts. For these, normally include a diagram when the documentation format supports one; prefer Mermaid for Markdown documentation unless the project uses another established format. Choose a diagram type that expresses the relationship clearly, label nodes and transitions with meaningful terms, and verify that the diagram matches the evidence and renders in the destination. A diagram should reveal structure or change that is cumbersome to hold in prose, not merely decorate the page or repeat every sentence. Explain its important implication in adjacent prose, and keep the explanation understandable if the diagram cannot render.

## Check the limits of the model

Read the page as someone who will use it to make a decision. What could they now predict? Is that prediction supported in the cases they are likely to encounter? Check tempting misreadings such as assuming an operation is atomic across several stages because one stage is atomic. Put meaningful limits where the reader forms the expectation. A short example or a link can support the explanation in place; send full procedures and exhaustive lookup details to their own homes when they interrupt the reasoning.
