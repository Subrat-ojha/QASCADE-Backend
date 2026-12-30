# QA memory: what Qascade reuses

**Decision:** Use history to choose what to test, not to decide what passed. Qascade implements these ideas independently using existing Postgres records. No upstream code or prompts were copied, and no new service, dependency or schema is required.

| Primary source | Practice worth reusing | Qascade adaptation and tradeoff |
| --- | --- | --- |
| Agent QA [overview](https://github.com/abdumateen/Agent-QA#readme) and [storage](https://github.com/abdumateen/Agent-QA/blob/main/core/agent_qa/storage.py) | Keep failure history, diagnoses and resolutions searchable. | Prioritize verified defects and Jira fix retests. Reuse existing records instead of syncing a second SQLite database. A resolved ticket suggests a retest, not a passing result. |
| LangGraph [memory guide](https://docs.langchain.com/oss/javascript/langgraph/memory) | Separate thread-local state from cross-session memory in custom namespaces. | Restrict history to the same owner and exact target origin (scheme, host and port). This keeps users and environments separate but misses related deployments on other origins. No graph runtime is needed. |
| agentic-test-explorer [memory implementation](https://github.com/srbarrios/agentic-test-explorer/blob/main/src/agentic_explorer/memory.py) | Keep session summaries and a bug catalog, then prioritize pages for later exploration. | Use aggregate outcomes by testing technique to suggest where to spend effort, not to rewrite agent instructions. Frequently tried techniques have more chances to find defects; counts alone cannot establish effectiveness. |

## What counts as evidence

The current brief defines scope. Selected, reviewed [Knowledge](../lib/knowledge-model.ts) can supply expected behavior; past observations cannot create requirements. For example, a previously verified checkout defect can prompt another boundary test after a Jira fix. Only a fresh observation in the current run can support a verdict or a new finding. See Qascade’s [planning and evidence rules](../AGENTS.md#architecture).

## Reuse limits

[Agent QA](https://github.com/abdumateen/Agent-QA/blob/main/LICENSE), [LangGraph](https://github.com/langchain-ai/langgraph/blob/main/LICENSE) and [agentic-test-explorer](https://github.com/srbarrios/agentic-test-explorer/blob/main/LICENSE) publish MIT licenses. If copying software or substantial portions, retain the respective copyright and permission notices. The software comes without warranty. These licenses do not establish terms for separate services or third-party dependencies.
