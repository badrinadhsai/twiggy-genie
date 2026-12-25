# Twiggy Genie MCP Server

## 1. Overview

The Twiggy Genie MCP Server exposes food-ordering functionality through the Model Context Protocol (MCP).

It provides a standardized interface that allows compatible AI assistants and agents to interact with the Twiggy Genie commerce backend through structured tools.

The server connects conversational AI workflows with restaurant discovery, menu retrieval, cart operations, and order management.

**Technology Stack**

- Node.js
- TypeScript
- Official MCP TypeScript SDK
- Streamable HTTP transport
- Express-compatible backend API integration

## 2. Purpose

The MCP server acts as the integration layer between AI clients and the Twiggy Genie backend.

Instead of allowing an AI assistant to directly access the database or execute unrestricted business operations, the server exposes a defined set of tools.

These tools allow an AI client to interact with commerce functionality through structured requests and responses.

### Main Responsibilities

- Expose commerce operations as MCP tools.
- Accept remote MCP connections.
- Authenticate incoming requests.
- Validate structured tool inputs.
- Forward authorized operations to the backend API.
- Return structured results to the MCP client.
- Maintain the separation between AI orchestration and commerce business logic.

## 3. Architecture

The MCP server communicates with the backend API rather than directly accessing PostgreSQL.

### Integration Architecture

```mermaid
flowchart TD
    A[AI Assistant / MCP Client]
    B[Remote MCP Server]
    C[Bearer Token Authentication]
    D[Tool Validation]
    E[Backend Commerce API]
    F[(PostgreSQL Database)]

    A --> B
    B --> C
    C --> D
    D --> E
    E --> F
    F --> E
    E --> D
    D --> B
    B --> A
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| MCP Client | Sends tool requests |
| MCP Server | Exposes MCP tools |
| Authentication | Validates bearer-token access |
| Tool Schemas | Define structured inputs |
| Backend API | Executes commerce operations |
| PostgreSQL | Stores persistent application data |

The backend remains responsible for business rules, user authorization, and database operations.

## 4. Transport Protocol

The MCP server uses **Streamable HTTP** transport.

This allows remote MCP clients to communicate with the server over HTTP.

### Production Endpoint

`https://twiggy-genie-mcp-0wro.onrender.com/mcp`

### Transport Characteristics

- Remote HTTP-based MCP communication.
- Structured tool discovery and invocation.
- Bearer-token authentication.
- JSON-based tool inputs and outputs.
- Communication with the backend commerce API.

The `/mcp` endpoint is the MCP communication endpoint. The service root URL is not the tool endpoint.

## 5. Authentication and Authorization

The MCP server requires a bearer token for protected MCP requests.

### Authentication Flow

1. The user authenticates with the Twiggy Genie application.
2. The application obtains the relevant user authentication token.
3. The MCP client sends the token with its MCP request.
4. The MCP server validates the authentication context.
5. Authorized tool requests are forwarded to the backend.
6. The backend enforces the relevant business and user-level authorization rules.

### Authorization Principles

- Requests must carry valid authentication credentials.
- User-specific operations must remain associated with the authenticated identity.
- Invalid or unauthorized requests must not execute commerce operations.
- The backend remains the authority for business-level authorization.

The MCP server does not maintain a separate user or commerce database.

## 6. Available MCP Tools

Twiggy Genie exposes eight commerce tools.

| Tool | Description |
|---|---|
| `search_restaurants` | Search restaurants using supported criteria |
| `get_menu` | Retrieve a restaurant's menu |
| `add_to_cart` | Add selected dishes to the user's cart |
| `view_cart` | Retrieve current cart information |
| `preview_order` | Generate an order preview |
| `place_order` | Place an order after valid user confirmation |
| `track_order` | Retrieve order status |
| `cancel_order` | Cancel an eligible order |

### 6.1 Restaurant Discovery

**`search_restaurants`**

Allows an AI assistant to search available restaurants using supported search criteria.

**`get_menu`**

Retrieves menu information for a selected restaurant.

### 6.2 Cart Management

**`add_to_cart`**

Adds selected dishes to the user's cart.

**`view_cart`**

Retrieves the current cart and its contents.

### 6.3 Order Management

**`preview_order`**

Creates an order preview so the user can review the intended order before placement.

**`place_order`**

Places an order only after the backend validates the required user-bound, unexpired confirmation.

**`track_order`**

Retrieves information about an existing order.

**`cancel_order`**

Requests cancellation of an order subject to the application's eligibility rules.

## 7. Tool Execution Lifecycle

When an AI assistant invokes an MCP tool, the following process takes place:

1. The MCP client sends a tool request.
2. The server receives the request through Streamable HTTP.
3. Authentication is checked.
4. The tool name and input are validated.
5. The corresponding backend API operation is invoked.
6. The backend processes the request.
7. The result is returned to the MCP server.
8. The MCP server returns the result to the client.

This approach keeps tool execution structured and separates the MCP interface from the underlying commerce implementation.

## 8. Order Confirmation Safety

Order placement is treated as a sensitive operation.

The MCP server exposes separate preview and placement tools.

### Confirmation Workflow

1. The AI assistant invokes `preview_order`.
2. The backend validates the cart and prepares the preview.
3. The user reviews the order.
4. The user explicitly confirms the order.
5. The backend validates the confirmation context.
6. The `place_order` operation proceeds only when the confirmation is valid and unexpired.

A model-generated statement indicating
