# Twiggy Genie Backend

## 1. Overview

The Twiggy Genie backend is the central application and business-logic layer of the food-ordering platform.

It provides REST APIs for customer operations, restaurant discovery, menu access, cart management, order processing, and AI-powered conversational interactions.

The backend also acts as the integration layer between the frontend, Google Gemini, the remote MCP server, and the PostgreSQL database.

**Technology Stack**

- Node.js
- Express 5
- JavaScript
- PostgreSQL 17
- Vercel AI SDK
- Google Gemini

## 2. Responsibilities

The backend handles the following application responsibilities:

- User authentication and profile management.
- Restaurant discovery and menu retrieval.
- Cart creation and management.
- Order preview and placement.
- Order tracking and cancellation.
- AI agent orchestration.
- MCP tool integration.
- Request validation and authorization.
- Database operations.
- Application health monitoring.

All important commerce operations are processed through backend business logic.

## 3. Backend Architecture

The backend follows a modular structure that separates routing, controllers, services, validation, middleware, and agent functionality.

### Request Flow

```mermaid
flowchart TD
    A[Frontend or MCP Client] --> B[Express Routes]
    B --> C[Authentication and Validation]
    C --> D[Controllers]
    D --> E[Business Logic and Services]
    E --> F[(PostgreSQL)]
    E --> G[External AI and MCP Integration]
    F --> H[Response]
    G --> H
    H --> I[Client]
```

### Main Layers

| Layer | Responsibility |
|---|---|
| Routes | Define API endpoints |
| Middleware | Authentication and request processing |
| Controllers | Handle requests and responses |
| Services | Execute business operations |
| Validators | Validate request inputs |
| Agent | Manage conversational AI workflows |
| Database | Store and retrieve application data |
| Configuration | Manage environment-based settings |

## 4. AI Agent Integration

The backend includes an AI agent runtime that powers Twiggy Genie's conversational food-ordering experience.

**AI Provider:** Google Gemini  
**Integration:** Vercel AI SDK

### Agent Components

The agent implementation is organized into modules responsible for:

- Provider configuration.
- MCP communication.
- Tool definitions.
- System prompting.
- Conversation storage.
- Agent runtime execution.

### Agent Workflow

1. Receive the user's conversational request.
2. Validate the request and retrieve conversation context.
3. Send the request to the configured AI provider.
4. Make available commerce tools accessible to the model.
5. Execute selected tools through the MCP integration.
6. Process tool results.
7. Stream the assistant response to the frontend.

The backend controls the interaction between the language model and commerce operations.

## 5. MCP Integration

The backend integrates with a separately deployed remote MCP server.

The MCP server exposes structured tools for interacting with the commerce API.

### Supported Tools

| Tool | Description |
|---|---|
| `search_restaurants` | Search available restaurants |
| `get_menu` | Retrieve restaurant menu information |
| `add_to_cart` | Add dishes to the cart |
| `view_cart` | Retrieve cart contents |
| `preview_order` | Preview an order before placement |
| `place_order` | Place an explicitly confirmed order |
| `track_order` | Retrieve order status |
| `cancel_order` | Cancel an eligible order |

### MCP Communication

The backend connects to the configured remote MCP endpoint using the MCP integration.

User-specific authentication is passed through the integration so that commerce operations remain associated with the authenticated user.

## 6. Order Processing and Validation

Order placement follows a controlled confirmation process.

### Workflow

1. The user adds dishes to the cart.
2. The backend retrieves the current cart.
3. The user requests an order preview.
4. The backend validates the order and generates a confirmation context.
5. The user explicitly confirms the order.
6. The backend validates the confirmation.
7. The order is placed only when the confirmation is valid and unexpired.
8. The backend returns the resulting order information.

Confirmation is associated with the relevant user and order preview.

A conversational response from the AI model alone is not sufficient to authorize order placement.

## 7. Database

The backend uses PostgreSQL 17 hosted on Neon.

### Database Responsibilities

- User and profile information.
- Restaurant records.
- Dish and menu information.
- Cart data.
- Order records.
- Order lifecycle information.

### Dataset

| Data | Count |
|---|---:|
| Restaurants | 120 |
| Dishes | 3,000 |

The original dataset identifiers are preserved during import.

The backend uses its database connection configuration to communicate with PostgreSQL.

## 8. API and Communication

The backend exposes HTTP API endpoints for application operations.

It also provides conversational endpoints used by the frontend.

### Communication Methods

| Method | Purpose |
|---|---|
| REST | Application and commerce APIs |
| Server-Sent Events | Streaming conversational responses |
| MCP | Structured AI tool communication |
| PostgreSQL | Persistent data storage |

### Health Endpoint

The backend provides a health endpoint for checking service availability and database connectivity.

```http
GET /api/health
```

Production endpoint:

`https://twiggy-genie-backend-8h2c.onrender.com/api/health`

The health response includes application and database status information.

## 9. Environment Configuration

The backend uses environment variables for deployment-specific configuration.

Create a `.env` file inside the backend directory for local development.

Common configuration variables include:

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Application environment |
| `HOST` | Server host |
| `PORT` | Server port |
| `DATABASE_URL` | PostgreSQL connection string |
| `CORS_ORIGIN` | Allowed frontend origin |
| `AI_PROVIDER` | Configured AI provider |
| `AI_PROVIDER_API_KEY` | AI provider credential |
| `AI_MODEL_ID` | Model identifier |
| `MCP_URL` | Remote MCP server URL |
| `MCP_TIMEOUT_MS` | MCP request timeout |
| `SESSION_TTL_HOURS` | Session lifetime |
| `CONFIRMATION_TTL_SECONDS` | Order confirmation validity |
| `AI_MAX_STEPS` | Agent execution step limit |
| `AI_MAX_HISTORY_MESSAGES` | Conversation history limit |
| `AI_MAX_MESSAGE_CHARS` | Maximum message length |
| `AI_STREAM_TIMEOUT_MS` | AI streaming timeout |

Use the actual `.env.example` file in the repository as the reference for required variables and defaults.

**Security:** Never commit real API keys, database credentials, or user tokens to GitHub.

## 10. Local Development

### Prerequisites

- Node.js 22 or later.
- npm.
- PostgreSQL database.
- Required environment variables.

### Installation

Clone the repository:

```bash
git clone https://github.com/badrinadhsai/twiggy-genie.git
```

Navigate to the backend directory:

```bash
cd twiggy-genie/backend
```

Install dependencies:

```bash
npm install
```

Configure the required environment variables using the repository's environment example.

### Start the Backend

```bash
npm start
```

Use the configured local host and port to access the backend.

## 11. Testing

The backend includes automated tests covering application functionality and business logic.

### Documented Test Baseline

**149 backend tests passed.**

The test coverage includes:

- API and route behaviour.
- Authentication and authorization.
- Input validation.
- Database operations.
- Restaurant and menu functionality.
- Cart operations.
- Order lifecycle.
- AI agent functionality.
- MCP integration.

Run the backend test suite using:

```bash
npm test
```

Run
