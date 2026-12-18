import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { supervisorNode } from "../agents/supervisor/supervisor.node.js";
import { designNode } from "../agents/design/design.node.js";
import { quantityNode } from "../agents/quantity/quantity.node.js";
import { orderNode } from "../agents/order/order.node.js";
import { procurementNode } from "../agents/procurement/procurement.node.js";
import { generalNode } from "../agents/general.node.js";
import { supportNode } from "../agents/support/support.node.js";
import { marketingNode } from "../agents/marketing/marketing.node.js";

const GraphState = Annotation.Root({
  // Replace with the latest authenticated UI history on every request. The
  // Postgres checkpointer persists the complete state by customer/thread ID.
  messages: Annotation({ reducer: (_previous, next) => next, default: () => [] }),
  customerId: Annotation({ reducer: (_previous, next) => next, default: () => null }),
  language: Annotation({ reducer: (_previous, next) => next, default: () => "English" }),
  route: Annotation({ reducer: (_previous, next) => next, default: () => "general" }),
  reply: Annotation({ reducer: (_previous, next) => next, default: () => "" }),
  suggested: Annotation({ reducer: (_previous, next) => next, default: () => [] }),
  calc: Annotation({ reducer: (_previous, next) => next, default: () => null }),
  orderPreview: Annotation({ reducer: (_previous, next) => next, default: () => null }),
});

let graph;
let checkpointer;

export async function initializeLangGraph() {
  if (graph) return graph;
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for LangGraph checkpointing.");
  checkpointer = PostgresSaver.fromConnString(process.env.DATABASE_URL);
  await checkpointer.setup();
  const workflow = new StateGraph(GraphState)
    .addNode("supervisor", supervisorNode)
    .addNode("design", designNode)
    .addNode("quantity", quantityNode)
    .addNode("order", orderNode)
    .addNode("procurement", procurementNode)
    .addNode("general", generalNode)
    .addNode("support", supportNode)
    .addNode("marketing", marketingNode)
    .addEdge(START, "supervisor")
    .addConditionalEdges("supervisor", (state) => state.route, {
      design: "design", quantity: "quantity", order: "order", procurement: "procurement", support: "support", marketing: "marketing", general: "general",
    })
    .addEdge("design", END)
    .addEdge("quantity", END)
    .addEdge("order", END)
    .addEdge("procurement", END)
    .addEdge("general", END)
    .addEdge("support", END)
    .addEdge("marketing", END);
  graph = workflow.compile({ checkpointer });
  return graph;
}

export async function runTileShowroomGraph({ messages, customerId, threadId, language }) {
  const activeGraph = await initializeLangGraph();
  return activeGraph.invoke(
    { messages, customerId, language, suggested: [], calc: null, orderPreview: null, reply: "", route: "general" },
    { configurable: { thread_id: threadId } },
  );
}

export async function closeLangGraph() {
  if (checkpointer?.end) await checkpointer.end();
  graph = undefined;
  checkpointer = undefined;
}
