# Smart Parking Availability and Decision Support System

> **Project status:** Development  
> **Academic project:** Capstone Project 2

## Overview

The Smart Parking Availability and Decision Support System is a proposed web-based system that supports drivers in making better parking-related decisions when visiting shopping malls.

Rather than relying on physical parking sensors, cameras, or real-time occupancy hardware, the system focuses on user interaction data. It records activities such as mall searches, parking-information views, page visits, and navigation requests. These behavioural signals will be analysed to estimate parking demand and support personalised recommendations and notifications.

The project combines parking information management, user behaviour analytics, parking-demand estimation, and decision-support functions in one web application.

## Problem Background

Finding parking at busy shopping malls can be time-consuming and frustrating. Many smart-parking solutions depend on costly hardware such as sensors, cameras, RFID systems, or IoT devices to monitor real-time parking occupancy.

This project explores an alternative approach: using interaction data collected from a web application to understand interest and potential parking demand. By analysing how users search for and engage with parking information, the system aims to provide useful estimated demand levels and decision-oriented guidance.

## Objectives

- Develop a web-based system for users to search and view parking information for shopping malls.
- Record relevant user interactions for behavioural analysis.
- Analyse user behaviour and historical interaction patterns.
- Estimate parking demand based on collected interaction data.
- Provide personalised parking recommendations using estimated demand and user preferences.
- Notify users when substantial changes in estimated parking demand occur.
- Provide administrative functions for managing mall, parking, user, and related system information.

## Planned Features and Modules

### Driver/User Features

- Account registration and login
- User profile management
- Shopping mall search
- Mall and parking-information viewing
- Parking-demand information viewing
- Navigation-request logging
- Personalised parking recommendations
- Demand-change notifications
- Favourite parking or mall preferences, where applicable

### Administrator Features

- Administrator login and access control
- User management
- Shopping mall management
- Parking-information management
- Promotion management
- Interaction-log monitoring
- Parking-demand and analytics viewing

### Intelligent Decision-Support Features

- User interaction logging
- Behaviour analysis
- Parking-demand estimation
- Demand-level classification or presentation
- Recommendation generation based on user preferences and estimated demand
- Notification generation when demand changes satisfy defined conditions

## System Concept

```text
Driver Interaction
(Search, View, Navigation Request)
                |
                v
       Interaction Data Storage
                |
                v
      Behaviour Analysis and
      Parking-Demand Estimation
                |
                v
       Decision-Support Logic
          |              |
          v              v
 Recommendation     Notification
```

The system is designed to estimate demand, not to claim real-time physical parking occupancy. Estimated availability and demand may differ from actual parking conditions because the project does not use sensor-based occupancy data.

## High-Level Architecture

```text
+-----------------------------------------------+
| Presentation Layer                            |
| React.js web application                      |
+-------------------------+---------------------+
                          |
+-------------------------v---------------------+
| Application Layer                             |
| Node.js and Express.js API                    |
+-------------+-------------------+-------------+
              |                   |
+-------------v-----+   +---------v------------+
| Parking Services  |   | Interaction Analytics |
+-------------+-----+   +---------+------------+
              |                   |
              +----------+--------+
                         |
              +----------v-----------+
              | Demand Estimation    |
              | and Decision Support |
              +----------+-----------+
                         |
              +----------v-----------+
              | Data Management      |
              | MySQL Database       |
              +----------------------+
```

## Technology Stack

| Area | Planned Technology |
| --- | --- |
| Frontend | React.js |
| Backend | Node.js |
| API framework | Express.js |
| Database | MySQL |
| Intelligent component | Behaviour analytics and parking-demand estimation approach to be finalised during implementation |
| Version control | Git and GitHub |

## Scope

The project will focus on a web-based prototype that manages parking-related information for shopping malls and uses recorded user interactions to support estimated parking-demand decisions.

In scope:

- Web-based user and administrator interfaces
- Mall and parking-information management
- User interaction recording
- Behaviour analysis and demand estimation
- Recommendation and notification functions
- Functional, integration, usability, and decision-support evaluation

## Limitations

- The system does not use physical parking sensors, cameras, RFID devices, or parking barriers.
- It does not provide guaranteed real-time parking occupancy.
- Demand estimates depend on the quantity and quality of collected user interaction data.
- Recommendations and notifications are decision-support outputs; users remain responsible for their final parking decisions.
- The prediction or analytics method will be selected and evaluated during development rather than assumed in advance.

## Planned Repository Structure

```text
smart-parking-decision-support-system/
|
├── frontend/                 # React.js application
├── backend/                  # Node.js and Express.js application
├── database/
│   ├── schema/               # MySQL schema scripts
│   ├── seed/                 # Development sample data
│   └── scripts/              # Database utilities
├── ml/
│   ├── data/                 # Approved/de-identified analysis data
│   ├── notebooks/            # Analysis experiments
│   ├── models/               # Model artefacts, if applicable
│   └── scripts/              # Data-processing and estimation scripts
├── docs/
│   ├── requirements/
│   ├── use-cases/
│   ├── system-design/
│   ├── database/
│   ├── ui-design/
│   └── dss/
├── tests/
├── .env.example
├── .gitignore
└── README.md
```

> The structure may be refined as the design and implementation progress.

## Development Phases

1. Requirement refinement  
2. System design: use cases, workflows, database design, UI/UX design, and architecture  
3. Development environment setup  
4. Core web-system development  
5. User-interaction logging  
6. Data preparation and behaviour analysis  
7. Parking-demand estimation development and evaluation  
8. Decision-support, recommendation, and notification integration  
9. System testing and evaluation  
10. Final documentation and presentation  

## Setup and Installation

### Prerequisites

Planned requirements:

- Node.js and npm
- MySQL Server
- Git

### Clone the Repository

```bash
git clone <repository-url>
cd smart-parking-decision-support-system
```

### Database setup

Create the database and tables, then load development data:

```bash
mysql -u root -p < database/schema/001_initial.sql
mysql -u root -p < database/seed/001_malls.sql
```

### Backend setup

```bash
cp .env.example .env
# Update the database settings and JWT_SECRET in .env
cd backend
npm install
npm run dev
```

The API runs on `http://localhost:4000` by default. Check it with `GET /api/health`.

### Frontend setup

```bash
cd frontend
npm install
npm run dev
```

Vite prints the local URL (normally `http://localhost:5173`). Set `VITE_API_URL` only if the API uses a different address.

Do not commit `.env` files, passwords, API keys, or other credentials to GitHub.

## Usage

Current user flow:

1. Register or log in.
2. Search for a shopping mall.
3. View mall and parking information.
4. View estimated demand and parking information.
5. Request navigation and receive a decision-support recommendation.

## Current implementation notes

- Demand is an **interest estimate**, calculated from the last two hours of searches, views, favourites, and navigation requests. It does not represent sensor-derived or guaranteed occupancy.
- `POST /api/malls/:id/interactions` stores behavioural signals. The public UI already records views and navigation requests.
- Authentication endpoints are available at `/api/auth/register` and `/api/auth/login`; admin analytics is protected at `/api/admin/analytics`.
- The next development increments are profile/favourite UI, administration screens, scheduled demand-change notifications, and evaluation with representative interaction data.

Planned administrator flow:

1. Log in with an administrator account.
2. Manage shopping malls, parking information, users, and promotions.
3. Review interaction data and estimated demand information.

## Documentation

The project documentation will include:

- Requirements Specification
- Use Case Specification
- System Module Specification
- System Workflow Specification
- Database Design and ERD
- UI/UX Design Specification
- System Architecture Design
- Behaviour-Driven Decision Support System Design
- Test Plan and Test Results
- Evaluation Materials

These documents will be maintained in the `docs/` directory where appropriate.

## Testing and Evaluation

The system is planned to be evaluated through:

- **Functional testing** — verifies that each system feature performs as required.
- **Integration testing** — verifies communication between the frontend, backend, database, analytics, and decision-support components.
- **Usability evaluation** — assesses whether users can understand and use the system effectively.
- **Demand-estimation evaluation** — assesses the selected estimation approach using appropriate data and criteria.
- **Decision-support evaluation** — verifies that recommendations and notifications follow the defined rules and intended system behaviour.

## Development Notes

- This repository is currently in the development stage.
- Planned features must not be treated as completed features until they are implemented and tested.
- Commit changes regularly with clear messages.
- Keep sensitive values in local `.env` files only.
- Do not commit `node_modules/`, credentials, private user data, or generated files that should be ignored.
- Changes to requirements, database design, and decision-support rules should be documented before implementation where possible.

## Academic Information

| Item | Details |
| --- | --- |
| Project title | Smart Parking Availability and Decision Support System |
| Programme | Computer Science Capstone Project 2 |
| Project type | University academic project |
| Current stage | Development |
| Repository purpose | Source code, project documentation, database scripts, and development records |

## License

This repository is currently intended for academic use. No open-source licence has been selected at this stage.
