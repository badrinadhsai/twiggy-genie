# Twiggy Genie

### AI-Powered Food Ordering Through Natural Language and Model Context Protocol (MCP)

**Good food begins with a conversation.**

Twiggy Genie is an AI-powered food ordering platform that enables users to discover restaurants, explore menus, manage shopping carts, preview orders, confirm purchases, and track order status through natural-language conversations.

The platform combines an intelligent AI assistant with a secure commerce backend and a remote Model Context Protocol (MCP) server. Users can interact with the assistant conversationally while the system executes structured, authenticated commerce operations.

## Live Application

| Component | URL |
|---|---|
| Web Application | https://twiggy-genie-4z8.pages.dev |
| Backend API | https://twiggy-genie-backend-8h2c.onrender.com |
| MCP Server | https://twiggy-genie-mcp-0wro.onrender.com/mcp |
| Backend Health | https://twiggy-genie-backend-8h2c.onrender.com/api/health |
| MCP Health | https://twiggy-genie-mcp-0wro.onrender.com/health |
| Source Code | https://github.com/badrinadhsai/twiggy-genie |

## Project Overview

Traditional food-ordering applications require users to navigate multiple screens, search through restaurant listings, browse menus, and manually manage their carts.

Twiggy Genie introduces a conversational approach to food ordering.

Users can express their requirements in natural language, such as:

- Find vegetarian restaurants near me.
- Show me the menu of a restaurant.
- Add two pizzas to my cart.
- Show my current cart.
- Preview my order.
- Place my order after confirmation.
- Track my order status.

The AI assistant interprets user requests and interacts with the commerce system through authenticated MCP tools. The backend remains responsible for business logic, data validation, authorization, and order execution.

## Key Features

### 1. User Authentication and Profiles
- User registration and login.
- Authenticated user sessions.
- Profile management.
- User-specific cart and order access.

### 2. Restaurant Discovery
- Search restaurants.
- Browse restaurant information.
- Explore available cuisines.
- View restaurant menus and dishes.

### 3. Intelligent Food Ordering
- Natural-language conversations.
- AI-powered intent understanding.
- Context-aware multi-turn interactions.
- Streaming assistant responses.
- Tool execution with understandable activity indicators.

### 4. Cart Management
- Add dishes to the cart.
- View cart contents.
- Update cart quantities.
- Remove items.
- Calculate order totals.

### 5. Secure Order Lifecycle
- Generate an order preview.
- Validate cart contents and order totals.
- Require explicit user confirmation.
- Place orders only after successful confirmation.
- Track order status.
- Cancel eligible orders.

### 6. Intelligent Guardrails
- Dietary preference validation.
- Allergen restrictions.
- Budget protection.
- Restaurant availability validation.
- Protection against unauthorized order placement.
- User-specific authorization and data isolation.

## System Architecture

Twiggy Genie follows a modular architecture consisting of a React frontend, an Express backend, a PostgreSQL database, a remote MCP server, and an AI-powered conversational agent.

### Architecture Overview

```mermaid
flowchart TD
    U[User] --> F[React Web Application]
    F --> B[Express Backend API]
    F --> G[AI Genie Chat Interface]
    G --> B
    B --> A[AI Agent Runtime]
    A --> L[Google Gemini]
    A --> M[Remote MCP Server]
    M --> B
    B --> D[(PostgreSQL Database)]
    B --> C[Commerce APIs]
    C --> D
```

### Architecture Components

**Frontend:** Provides the customer-facing web application, authentication, restaurant browsing, cart management, and conversational ordering interface.

**Backend:** Handles authentication, user profiles, restaurant and menu APIs, cart operations, order management, business rules, and AI agent orchestration.

**AI Agent:** Uses Google Gemini through the Vercel AI SDK to understand natural-language requests and determine the appropriate commerce operations.

**MCP Server:** Exposes structured commerce capabilities through the Model Context Protocol using Streamable HTTP transport and bearer-token authentication.

**Database:** PostgreSQL stores user information, restaurants, dishes, carts, orders, and related application data.

For more information, see [ARCHITECTURE.md](./ARCHITECTURE.md).

## MCP Integration

Twiggy Genie uses the Model Context Protocol to connect the AI assistant with structured commerce functionality.

The remote MCP server exposes eight tools:

| Tool | Description |
|---|---|
| `search_restaurants` | Search available restaurants. |
| `get_menu` | Retrieve restaurant menus. |
| `add_to_cart` | Add dishes to the user's cart. |
| `view_cart` | Retrieve current cart contents. |
| `preview_order` | Generate and validate an order preview. |
| `place_order` | Place an order after valid confirmation. |
| `track_order` | Retrieve order status. |
| `cancel_order` | Cancel an eligible order. |

The MCP server delegates commerce operations to the backend API. It does not independently access the database or implement a separate source of business truth.

### Order Confirmation and Safety

Order placement follows a controlled confirmation workflow:

1. The user requests an order.
2. The assistant prepares an order preview.
3. The backend validates the cart, pricing, restrictions, and confirmation state.
4. The user explicitly confirms the preview.
5. The backend validates the confirmation and places the order.
6. The assistant communicates the result.

The AI model cannot independently execute the final order-placement operation without the required user confirmation.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4, JavaScript |
| Backend | Node.js, Express 5, JavaScript |
| Database | PostgreSQL 17, Neon |
| AI Integration | Google Gemini, Vercel AI SDK |
| MCP | TypeScript, Official MCP SDK, Streamable HTTP |
| API Communication | REST APIs, Server-Sent Events |
| Frontend Hosting | Cloudflare Pages |
| Backend Hosting | Render |
| MCP Hosting | Render |
| Version Control | Git, GitHub |

## Dataset

The application uses the supplied restaurant and food catalogue dataset.

| Dataset Component | Records |
|---|---:|
| Restaurants | 120 |
| Dishes | 3,000 |
| Original Intent Categories | 40 |

The original dataset identifiers are preserved to maintain consistency across application operations and evaluation scenarios.

## Evaluation and Testing

The project includes automated testing across its major components.

| Component | Tests Passed |
|---|---:|
| Backend | 149 |
| Frontend | 187 |
| MCP Server | 48 |
| Evaluation Harness | 11 |
| **Total** | **395** |

Reported automated test baseline: **395 passed, 0 failed**.

Testing covers authentication, APIs, commerce operations, AI agent
