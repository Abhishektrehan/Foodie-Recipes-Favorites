# Foodie-Recipes-Favorites
recipes for food lover

## Render API

The current `foodie-recipes-favorites.onrender.com` service returns 404 for `/api/recipes`, so it is not serving this Flask API. Create a separate service from this repository with **Render → New → Blueprint**. The included `render.yaml` sets the backend folder as the root and starts it with Gunicorn.

The frontend expects the API at `https://foodie-recipes-api.onrender.com`. If Render assigns a different service URL, update `js/config.js` and the GitHub Pages fallback in `js/script.js`.

To enable contact email, configure `RESEND_API_KEY`, `CONTACT_FROM_EMAIL` (a verified Resend sender), and `CONTACT_TO_EMAIL` in Render. Keep the API key in Render's environment settings, never in frontend JavaScript.
