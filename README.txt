OAKK WOOD SCHOOL - BACKEND
===========================

Setup Instructions:
1. Install Node.js (v18 or higher)
2. Run: npm install
3. Set environment variable: MONGODB_URI=your_mongodb_connection_string
4. Run: node server.js

API Endpoints:
  POST /admissions      - Submit an admission application
  GET  /admissions/stats - Get total and pending count
  GET  /health          - Server health + MongoDB status

The server also serves the frontend from the public/ folder.
