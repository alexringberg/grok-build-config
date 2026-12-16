# Domain Glossary

<!-- The team's shared business vocabulary. Agents read it when planning (/ticket-plan, /grill),
     naming new code, and reviewing. Commit it with the code; init-repo never overwrites it.
     Business terms only (not tech like "DTO" or "repository"). One or two lines per entry.
     /grill proposes additions as tickets surface new or conflicting terms; edit freely. -->

## Terms

<!-- Format (alphabetical):

**Term**: what it means in this business, in one sentence.
- *Avoid:* synonyms people use that should map to this term
- *Code:* `ClassName`, `table_name`, GraphQL `typeName` (where it lives)

Example:

**Settlement**: the end-of-day process that finalizes a trade's cash and position movements.
- *Avoid:* clearing, close-out, EOD run
- *Code:* `SettlementService`, `dbo.Settlements`, GraphQL `Settlement`
-->

## Known Ambiguities

<!-- Words that mean different things in different places, until the team settles them.
e.g. **Account**: the customer's legal entity in Billing, but a login in Identity. Prefer *Customer* / *User*. -->
