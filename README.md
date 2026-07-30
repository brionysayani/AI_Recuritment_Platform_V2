# AI Recruitment Platform

A modern, intelligent hiring management platform built with React, TypeScript, Python, and Supabase. The platform streamlines recruitment with AI-powered CV evaluation, project management, and candidate tracking.

## Features

- **Dashboard Overview** - Centralized view of all hiring projects and statistics
- **Project Management** - Create and manage multiple hiring projects
- **CV Evaluator** - AI-powered resume analysis with weighted criteria scoring
- **Criteria Management** - Build, duplicate, and manage reusable evaluation criteria sets
- **Candidate Tracking** - Detailed candidate profiles with status management
- **Python AI Backend** - CV processing pipeline via FastAPI, LangChain, and LangGraph
- **Real-time Updates** - Live data synchronization with Supabase
- **Responsive Design** - Optimized for desktop and mobile

## Tech Stack

- **Frontend**: React 19 + TypeScript 6
- **Build Tool**: Vite 8
- **Routing**: React Router DOM 7
- **State Management**: Zustand 5
- **Backend**: Supabase 2
- **AI**: OpenAI `gpt-4o-mini` for text, criteria, and hiring-content generation
- **CV Processing**: Python FastAPI backend (`VITE_AI_BACKEND_URL`)
- **Animations**: Framer Motion 12
- **Icons**: Lucide React
- **Styling**: CSS Modules

## Prerequisites

- Node.js v18+
- npm or yarn
- A [Supabase](https://supabase.com) project
- An OpenAI API key (`OPENAI_API_KEY`)
- Python 3.11+ for the AI backend

## Installation

1. **Open the project folder**
   ```bash
   cd your-project-folder
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**

   Create a `.env` file in the root directory:
   ```env
   VITE_SUPABASE_URL=your_supabase_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   OPENAI_API_KEY=your_openai_api_key
   OPENAI_MODEL=gpt-4o-mini
   VITE_AI_BACKEND_URL=http://localhost:8000
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```

   The app will be available at `http://localhost:5173`

## Available Scripts

- `npm run dev` - Start the development server with hot reload
- `npm run build` - Build for production
- `npm run preview` - Preview the production build locally
- `npm run lint` - Run ESLint

## Project Structure

```
src/
├── components/          # Reusable UI components
│   ├── auth/            # Auth provider and protected routes
│   ├── brand/
│   └── layout/
├── data/                # Mock data and constants
├── lib/                 # Third-party configurations (Supabase client)
├── pages/
│   ├── CVEvaluator/     # Criteria management UI
│   ├── Dashboard/       # Project overview
│   ├── HomeOverview/
│   ├── Login/
│   └── ProjectDetail/   # Candidates, evaluations, job posts, settings
├── services/
│   ├── aiCriteriaGenerator.ts  # OpenAI-powered criteria generation
│   ├── aiJobDescription.ts
│   ├── cvEvaluation.ts         # Python AI backend dispatch + DB polling
│   └── hiringProjects.ts       # Supabase CRUD for projects & candidates
├── store/               # Zustand store
└── types/               # TypeScript types (database.ts)
```

## Supabase Setup

1. Create a project at [supabase.com](https://supabase.com)
2. Set up the required tables — refer to `src/types/database.ts` for the full schema
3. Copy your project URL and anon key to `.env`
4. Configure authentication providers as needed

## CV Evaluation Flow

1. A CV file (or existing candidate) is submitted from the UI
2. The file and project/criteria context are sent to the Python AI backend (`VITE_AI_BACKEND_URL`)
3. The backend processes the CV with LangGraph and writes the result to `cv_evaluations`
4. The frontend polls the database every 3 seconds (up to 2 minutes) until the record appears
5. The completed evaluation is returned and displayed in the UI

## Deployment

### Building for Production

```bash
npm run build
```

The production build outputs to `dist/`. 

### Deployment Platforms

This project includes configuration files for multiple hosting platforms:

#### Vercel (Recommended)
- The `vercel.json` file is already configured
- Simply connect your GitHub repo to Vercel
- Vercel will automatically detect the Vite project and deploy
- Add these Environment Variables in Vercel for Production, Preview, and Development before testing AI interviews:
  ```env
  VITE_SUPABASE_URL=your_supabase_url
  VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
  SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
  OPENAI_API_KEY=your_openai_api_key
  OPENAI_TTS_MODEL=tts-1
  OPENAI_TTS_VOICE=shimmer
  OPENAI_TRANSCRIPTION_MODEL=whisper-1
  ```
- If `/api/tts` or `/api/transcribe` returns `OPENAI_CONFIG_MISSING` in Vercel logs, redeploy after adding `OPENAI_API_KEY`.
- If recording upload preparation returns `Server recording upload is not configured`, redeploy after adding `SUPABASE_SERVICE_ROLE_KEY`.

#### Netlify
- The `netlify.toml` file is already configured
- Connect your GitHub repo to Netlify
- Build command: `npm run build`
- Publish directory: `dist`

#### Other Static Hosts
- The `public/_redirects` file handles SPA routing for most static hosts
- For Apache servers, `.htaccess` is included in the `public` folder

### Important: SPA Routing Configuration

This is a Single Page Application (SPA) using client-side routing. When users refresh the page or access a route directly (e.g., `/candidates`), the server needs to serve `index.html` for all routes. The configuration files mentioned above handle this automatically.

If you encounter 404 errors when refreshing pages:
1. Ensure the appropriate config file is deployed with your app
2. Verify your hosting platform supports SPA redirects
3. Check that the build output includes the redirect configuration

## License

Proprietary software.

## Support

Contact the project owner for support.

---

Built as an AI recruitment platform.
