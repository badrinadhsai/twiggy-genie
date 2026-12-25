# Twiggy Genie — System Architecture

## 1. Introduction

Twiggy Genie is a conversational food-ordering application that combines artificial intelligence, backend commerce services, and the Model Context Protocol (MCP).

The system allows users to interact with a food-ordering assistant using natural language. The assistant interprets user requests and invokes structured commerce tools to perform restaurant discovery, menu retrieval, cart management, order preview, order placement, tracking, and cancellation.

The architecture separates the customer interface, application logic, AI orchestration, MCP integration, and persistent data storage.

This separation provides a clear boundary between AI-generated decisions and backend-controlled business operations.

## 2. Architecture Overview

The system consists of five primary components:

1. Customer-facing frontend application.
2. Backend API and business logic.
3. AI agent runtime.
4. Remote MCP server.
5. PostgreSQL database.

### High-Level Architecture

```mermaid
flowchart TD
    A([Customer]) <--> B[React Frontend]
    B <--> C[Express Backend API]
    C <--> D[AI Agent Runtime]

    D <--> E[Google Gemini]
    D <--> F[Remote MCP Server]

    F <--> C
    C <--> G[(PostgreSQL Database)]
```

### Component Overview

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | React, Vite, Tailwind CSS | Customer-facing interface |
| Backend | Node.js, Express | API and business logic |
| AI Agent | Vercel AI SDK | Natural-language interaction and orchestration |
| Language Model | Google Gemini | Understanding requests and generating responses |
| MCP Server | MCP TypeScript SDK | Structured commerce tool execution |
| Database | PostgreSQL | Persistent application data |

The frontend communicates with the backend API for application operations and conversational interactions.

The AI agent runtime is hosted within the backend application. It communicates with Google Gemini and uses the remote MCP server to access structured commerce functionality.

The MCP server forwards authorized operations to the backend API. The backend validates requests and performs the corresponding business operations against PostgreSQL.

## 3. Frontend Architecture

**Technology:** React 19, Vite 8, Tailwind CSS 4, JavaScript.

The frontend provides the customer-facing experience.

### Main Responsibilities

- User registration and authentication.
- Profile management.
- Restaurant discovery and menu browsing.
- Shopping cart management.
- Conversational AI interaction.
- Streaming assistant responses.
- Order confirmation.
- Order tracking and cancellation.
- Displaying order results and application feedback.

### Application Structure

The frontend follows a component-based architecture.

Major functional areas include:

| Area | Responsibility |
|---|---|
| Authentication | Registration, login, and session handling |
| Restaurants | Restaurant discovery and browsing |
| Menu | Restaurant dishes and menu information |
| Cart | Cart items, quantities, and totals |
| Genie | Conversational ordering interface |
| Orders | Order information and lifecycle |
| Tracking | Order status and cancellation |

### AI Conversation Interface

The Genie interface communicates with the backend conversational endpoint.

It supports:

- Streaming responses.
- Multi-turn conversation history.
- Tool execution feedback.
- Cart-related updates.
- Order preview information.
- Explicit order confirmation.

Server-Sent Events (SSE) are used to deliver streaming responses to the frontend.

The interface presents commerce operations in a customer-friendly format rather than exposing internal implementation details.

## 4. Backend Architecture

**Technology:** Node.js, Express 5, JavaScript, PostgreSQL.

The backend acts as the central application and business-logic layer.

### Main Responsibilities

- Authentication and authorization.
- User profile management.
- Restaurant and menu APIs.
- Cart operations.
- Order management.
- AI agent orchestration.
- MCP integration.
- Business-rule enforcement.
- Input validation.
- Database communication.

### Backend Components

| Component | Responsibility |
|---|---|
| Routes | Define application API endpoints |
| Controllers | Handle incoming requests and responses |
| Services | Implement application and commerce operations |
| Middleware | Authentication, authorization, and request processing |
| Validators | Validate request data |
| Agent Runtime | Coordinate AI interactions and tool execution |
| Database Layer | Manage PostgreSQL operations |

The backend maintains the application's business rules and acts as the authoritative layer for commerce operations.

AI-generated requests are not treated as trusted business operations. Requests are validated before execution.

## 5. AI Agent Architecture

**Technology:** Google Gemini, Vercel AI SDK.

The AI agent enables natural-language interaction with the food-ordering platform.

Users can express requests without knowing the underlying API endpoints or tool names.

### Agent Workflow

1. Receive the user's message through the backend.
2. Retrieve the relevant conversation context.
3. Send the request and available tool definitions to the configured language model.
4. Interpret the model's response.
5. Execute the appropriate authorized tool when required.
6. Process the tool result.
7. Continue the conversation when additional information is needed.
8. Stream the response to the frontend through the backend.

### Agent Capabilities

- Natural-language intent understanding.
- Restaurant and menu discovery.
- Context-aware conversation.
- Tool selection and execution.
- Cart-related interactions.
- Order preview and confirmation workflows.
- Order tracking and cancellation.

### Agent and Business Logic Separation

The AI agent determines which operation is appropriate based on the conversation.

The backend determines whether that operation is valid and authorized.

This separation prevents the language model from becoming the source of truth for order totals, user authorization, or order execution.

## 6. Model Context Protocol Integration

**Technology:** Official MCP TypeScript SDK, Streamable HTTP.

Twiggy Genie uses MCP to expose structured commerce operations to the AI agent.

The MCP server provides a standardized interface between the AI agent and the backend commerce API.

### MCP Communication

The remote MCP endpoint is:

`https://twiggy-genie-mcp-0wro.onrender.com/mcp`

The server uses Streamable HTTP transport.

Requests require a valid bearer token associated with the authenticated user.

### Available MCP Tools

| Tool | Purpose |
|---|---|
| `search_restaurants` | Search restaurants using supported criteria |
| `get_menu` | Retrieve a restaurant's menu |
| `add_to_cart` | Add selected dishes to the user's cart |
| `view_cart` | Retrieve the current cart |
| `preview_order` | Validate and preview an order |
| `place_order` | Place an order after valid confirmation |
| `track_order` | Retrieve order status |
| `cancel_order` | Cancel an eligible order |

### MCP Request Lifecycle

1. The AI agent selects a tool based on the user's request.
2. The MCP client sends a structured tool request.
3. The MCP server authenticates the request.
4. The server validates the tool input.
5. The corresponding backend API operation is invoked.
6. The backend performs the required business operation.
7. The result is returned through MCP.
8. The AI agent uses the result to continue the conversation.

The MCP server does not maintain a separate commerce database. The backend remains responsible for business logic and persistent application data.

## 7. Database Architecture

**Technology:** PostgreSQL 17, hosted on Neon.

PostgreSQL provides persistent storage for the application's users, restaurant catalogue, dishes, carts, orders, and related application information.

### Dataset

| Entity | Records |
|---|---:|
| Restaurants | 120 |
| Dishes | 3,000 |
| Original Intents | 40 |

The supplied dataset identifiers are preserved.

### Data Responsibilities

The database supports:

- User and profile records.
- Restaurant information.
- Restaurant menus and dishes.
- Cart data.
- Order information.
- Order lifecycle and status information.
- Application-related persistent records.

### Database Design

The backend communicates with PostgreSQL to perform validated database operations.

Database constraints and application-level validation help maintain data consistency and enforce business rules.

The commerce environment uses simulated ordering operations. It does not represent a real payment processing or delivery infrastructure.

## 8. Authentication and Security

Security is implemented across the frontend, backend, and MCP integration.

### Authentication

- Users authenticate through the backend authentication APIs.
- Protected application operations require valid authentication.
- User-specific operations are associated with the authenticated user.

### MCP Security

- MCP requests require bearer-token authentication.
- The MCP server validates tokens through the backend authentication service.
- MCP sessions are associated with the authenticated user.
- Tool inputs are validated before execution.
- User authorization is enforced for commerce operations.

### Order Confirmation

Order placement follows an explicit confirmation workflow.

1. The user requests an order preview.
2. The backend validates the order.
3. A confirmation is generated for the authenticated user.
4. The user explicitly confirms the order.
5. The backend validates the confirmation before placing the order.

The language model cannot independently bypass the backend confirmation requirements.

## 9. Order Lifecycle

Twiggy Genie supports a simulated food-ordering lifecycle.

### Order Workflow

1. Search for restaurants.
2. Retrieve the selected restaurant's menu.
3. Add dishes to the shopping cart.
4. Review the current cart.
5. Preview the order.
6. Explicitly confirm the order.
7. Place the order.
8. Track the order status.
9. Cancel the order when cancellation is permitted.

The backend validates order operations and maintains the authoritative order state.

## 10. Deployment Architecture

Twiggy Genie uses separate hosting services for its frontend, backend, MCP server, and database.

| Component | Hosting Platform |
|---|---|
| Frontend | Cloudflare Pages |
| Backend API | Render |
| Remote MCP Server | Render |
| PostgreSQL Database | Neon |
| AI Model | Google Gemini |

### Deployment URLs

**Frontend Application**

https://twiggy-genie-4z8.pages.dev

**Backend Health Endpoint**

https://twiggy-genie-backend-8h2c.onrender.com/api/health

**Remote MCP Endpoint**

https://twiggy-genie-mcp-0wro.onrender.com/mcp

**MCP Health Endpoint**

https://twiggy-genie-mcp-0wro.onrender.com/health

The frontend communicates with the deployed backend API. The backend coordinates AI interactions, MCP requests, and database operations.

The deployment uses free-tier hosting services, which may introduce cold starts or temporary availability limitations.

## 11. Technology Stack Summary

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4 |
| Backend | Node.js, Express 5 |
| Programming Languages | JavaScript, TypeScript |
| AI Integration | Vercel AI SDK, Google Gemini |
| Tool Integration | Model Context Protocol |
| MCP Transport | Streamable HTTP |
| Database | PostgreSQL 17 |
| Database Hosting | Neon |
| Frontend Hosting | Cloudflare Pages |
| Backend and MCP Hosting | Render |
| Testing | Vitest |
| Version Control | Git, GitHub |

## 12. System Limitations

The current implementation is designed as a simulated food-ordering platform.

The following limitations apply:

- Orders are simulated rather than sent to real restaurants.
- Payment processing is not integrated.
- Real kitchen and delivery operations are not integrated.
- Availability depends on the deployed hosting services.
- Free-tier hosting may introduce cold starts and service limitations.
- AI responses depend on the availability and behavior of the configured language model.

These limitations do not change the application's core architecture or its MCP-based commerce interaction model.

## 13. Conclusion

Twiggy Genie demonstrates how an AI-powered food-ordering application can use natural-language interaction and the Model Context Protocol to execute structured commerce operations.

The architecture combines a customer-facing React application, an Express backend, an AI agent runtime, a remote MCP server, and PostgreSQL storage.

By keeping business rules, authentication, authorization, and order confirmation within the backend, the system maintains control over commerce operations while allowing users to interact through a conversational interface.
