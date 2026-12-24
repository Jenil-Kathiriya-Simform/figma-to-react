# Figma fixtures

Hand-written stand-ins for Figma MCP responses, used by the script tests so no
test ever calls Figma. They follow the documented shapes (get_metadata returns
an XML outline, get_variable_defs a JSON object of name to value,
get_design_context React + Tailwind reference code). Replace or extend them
with recorded real responses when the formats are confirmed.

| File | Stands in for |
| --- | --- |
| `metadata-login.xml` | get_metadata on a single Login frame |
| `metadata-page.xml` | get_metadata on a page with several screens, breakpoints, a dark theme, an error state and a component library |
| `variable-defs-light.txt` | get_variable_defs on a light-theme node (file with variables) |
| `variable-defs-dark.txt` | get_variable_defs on a dark-theme frame |
| `design-context-login.txt` | get_design_context on the Login frame, using variables |
| `design-context-novars.txt` | get_design_context on a frame of a file without variables (raw values only) |
| `draft-*.json` | drafts the figma-extractor agent would write for those chunks |
