# Foodie-Recipes-Favorites
recipes for food lover

## Deploy the Flask API with PythonAnywhere

1. Upload the `backend` folder to your PythonAnywhere home directory.
2. Create a PythonAnywhere web app with **Manual configuration** and use a virtual environment for the same Python version.
3. Install the backend dependencies in that virtual environment with `pip install -r requirements.txt` from the uploaded `backend` folder.
4. In the web app's WSGI configuration file, add the backend folder to `sys.path` and import the Flask app as `application`:

   ```python
   import sys
   path = "/home/YOUR_USERNAME/Recipe-Favorites/backend"
   if path not in sys.path:
       sys.path.insert(0, path)
   from app import app as application
   ```

5. Reload the web app. Its API base URL will be `https://YOUR_USERNAME.pythonanywhere.com`.
6. Put that URL in `window.FOODIE_API_URL` in `js/config.js`, then publish the frontend to GitHub Pages. Flask-CORS is enabled for the API.

The SQLite database is stored in the backend folder, so keep that folder in a writable location on your account.
