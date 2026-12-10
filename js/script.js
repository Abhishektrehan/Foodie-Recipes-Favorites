// ==========================================
// 1. RECIPE DATA
// ==========================================

const configuredApi = (window.FOODIE_API_URL || "").trim().replace(/\/$/, "");
const isLiveServer = ["5500", "5501"].includes(location.port);
const isGitHubPages = location.hostname.endsWith(".github.io");
const deployedApi = "https://foodie-recipes-api.onrender.com";
const API = configuredApi || (isLiveServer
    ? "http://127.0.0.1:5000"
    : isGitHubPages ? deployedApi : "");
const _fetch = window.fetch.bind(window);
window.fetch = (url, options) =>
    _fetch(typeof url === "string" && url.startsWith("/api/") ? API + url : url, options);
let recipes = [];
let onlineRecipes = [];
let onlineSearchRequest = 0;

// ==========================================
// 2. FAVORITES STORAGE
// ==========================================

let favorites = [];

let currentCategory = "All";
let visibleRecipeCount = 8;
let renderVersion = 0;
let previousFocus = null;
let checkedIngredients = {};
try { checkedIngredients = JSON.parse(localStorage.getItem("shoppingIngredients") || "{}"); } catch (error) { checkedIngredients = {}; }
let recentIds = [];
try { recentIds = JSON.parse(localStorage.getItem("recentRecipes") || "[]"); if (!Array.isArray(recentIds)) recentIds = []; } catch (error) { recentIds = []; }
let userRatings = {};
try { userRatings = JSON.parse(localStorage.getItem("recipeRatings") || "{}"); } catch (error) { userRatings = {}; }
let mealPlan = {};
try { mealPlan = JSON.parse(localStorage.getItem("mealPlan") || "{}"); } catch (error) { mealPlan = {}; }
const temperatureUnit = "C";
let cookingSteps = [];
let currentCookingStep = 0;
let activeRecipeId = null;

function asList(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch (error) { return []; } }
    return [];
}

function normalizeRecipe(raw, index) {
    const recipe = { ...raw, id: Number(raw.id ?? index + 1) };
    recipe.ingredients = asList(raw.ingredients);
    recipe.instructions = asList(raw.instructions);
    recipe.time = raw.time || (raw.minutes ? `${raw.minutes} min` : "Time not listed");
    const hours = Number((recipe.time.match(/(\d+)\s*hr/i) || [0, 0])[1]);
    const mins = Number((recipe.time.match(/(\d+)\s*min/i) || [0, 0])[1]);
    recipe.minutes = Number(raw.minutes) || (hours * 60 + mins);
    recipe.vegetarian = typeof raw.vegetarian === "boolean" ? raw.vegetarian : !/chicken|beef|salmon|tuna|pork|sausage|meat|patty|bacon|ham|fish|prawn|shrimp/i.test(`${recipe.name} ${recipe.ingredients.join(" ")}`);
    recipe.difficulty = raw.difficulty || (recipe.minutes >= 60 ? "Hard" : recipe.minutes > 35 ? "Medium" : "Easy");
    recipe.tags = asList(raw.tags);
    if (!recipe.tags.length) recipe.tags = [...(recipe.minutes > 0 && recipe.minutes <= 30 ? ["Quick ⚡"] : []), ...(recipe.vegetarian && /spinach|tomato|cucumber|carrot|cabbage|bell pepper|broccoli|vegetable|lettuce/i.test(recipe.ingredients.join(" ")) ? ["Healthy 🥗"] : [])];
    return recipe;
}


// ==========================================
// 3. IMAGE FALLBACK
// ==========================================

function attachImageFallback(container) {

    const images = container.querySelectorAll("img");

    images.forEach(img => {

        img.addEventListener("error", function () {

            this.onerror = null;

            this.src =
                "data:image/svg+xml;charset=UTF-8," +
                encodeURIComponent(`
                    <svg xmlns="http://www.w3.org/2000/svg"
                         width="600" height="400">
                        <rect width="100%" height="100%"
                              fill="#fff0e8"/>
                        <text x="50%" y="58%"
                              text-anchor="middle"
                              font-size="24"
                              fill="#c95725">
                            Recipe image unavailable
                        </text>
                    </svg>
                `);

        });

    });

}


// ==========================================
// 4. CREATE RECIPE CARD
// ==========================================

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[character]));
}

function createRecipeCard(recipe) {

    const isSaved = favorites.includes(recipe.id);
    const pantryTerms = document.getElementById("pantryInput")?.value.toLowerCase().split(",").map(term => term.trim()).filter(Boolean) || [];
    const pantryCount = recipe.ingredients.filter(item => pantryTerms.some(term => term && item.toLowerCase().includes(term))).length;
    const pantryPercent = recipe.ingredients.length ? Math.round(pantryCount / recipe.ingredients.length * 100) : 0;

    return `

        <div class="recipe-card" data-id="${recipe.id}" tabindex="0" role="group" aria-label="Recipe: ${escapeHTML(recipe.name)}">

            <img
                src="${recipe.image}"
                alt="${recipe.name}"
                loading="lazy"
            >

            <div class="recipe-info">

                <span class="category-label">
                    ${escapeHTML(recipe.category)}
                </span>
                <span class="diet-dot ${recipe.vegetarian ? "" : "nonveg"}" title="${recipe.vegetarian ? "Vegetarian" : "Non-vegetarian"}"></span> ${recipe.difficulty}

                <h3>${escapeHTML(recipe.name)}</h3>

                <div class="recipe-meta">

                    <span>${escapeHTML(recipe.time)}</span>

                    <span class="rating">
                        ★ ${escapeHTML(recipe.rating ?? "—")}
                    </span>

                </div>
                <div class="recipe-tags">${recipe.tags.map(tag => `<span>${escapeHTML(tag)}</span>`).join("")}</div>
                ${pantryTerms.length ? `<p class="pantry-match">You have ${pantryCount} of ${recipe.ingredients.length} ingredients (${pantryPercent}%)</p>` : ""}

                ${recipe.apiId ? "" : `<button
                    class="favorite-btn ${isSaved ? "saved" : ""}"
                    data-action="favorite"
                    data-id="${recipe.id}"
                >
                    ${isSaved
                        ? "♥ Saved"
                        : "♡ Add to Favorites"
                    }
                </button>`}

            </div>

        </div>

    `;

}


// ==========================================
// 5. DISPLAY ALL RECIPES
// ==========================================

function displayRecipes() {

    const container = document.getElementById(
        "recipeContainer"
    );

    const search = document.getElementById(
        "searchInput"
    ).value.toLowerCase().trim();
    const ingredientTerms = document.getElementById("ingredientSearch").value.toLowerCase().split(",").map(term => term.trim()).filter(Boolean);
    const sort = document.getElementById("sortSelect").value;
    const diet = document.getElementById("dietFilter").value;
    const maxTime = Number(document.getElementById("maxTime").value);
    const pantryTerms = document.getElementById("pantryInput").value.toLowerCase().split(",").map(term => term.trim()).filter(Boolean);
    const pantrySort = pantryTerms.length > 0;

    const filteredRecipes = recipes.filter(recipe => !recipe.apiId).filter(recipe => {

        const matchesSearch =

            recipe.name.toLowerCase().includes(search) ||
            recipe.category.toLowerCase().includes(search);

        const matchesCategory =

            currentCategory === "All" ||
            recipe.category === currentCategory;

        const ingredientText = recipe.ingredients.join(" ").toLowerCase();
        const matchesIngredients = ingredientTerms.every(term => ingredientText.includes(term));
        const matchesDiet = diet === "All" || (diet === "Veg" ? recipe.vegetarian : !recipe.vegetarian);
        const matchesTime = maxTime === 0 || (recipe.minutes > 0 && recipe.minutes <= maxTime);
        return matchesSearch && matchesCategory && matchesIngredients && matchesDiet && matchesTime;

    });


    const loadMore = document.getElementById("loadMore");
    loadMore.hidden = filteredRecipes.length <= visibleRecipeCount;
    const version = ++renderVersion;
    container.setAttribute("aria-busy", "true");

    if (filteredRecipes.length === 0) {

        container.innerHTML = `

            <p class="empty-message">
                No recipes found! Try another search.
            </p>

        `;

        container.setAttribute("aria-busy", "false");
        return;

    }


    if (sort === "rating") filteredRecipes.sort((a,b) => Number(b.rating)-Number(a.rating));
    if (sort === "name") filteredRecipes.sort((a,b) => a.name.localeCompare(b.name));
    if (sort === "time") filteredRecipes.sort((a,b) => (a.minutes || Infinity)-(b.minutes || Infinity));
    const pantryScore = recipe => pantryTerms.filter(term => recipe.ingredients.join(" ").toLowerCase().includes(term)).length;
    if (pantrySort) filteredRecipes.sort((a,b) => pantryScore(b)-pantryScore(a));
    const page = filteredRecipes.slice(0, visibleRecipeCount);
    container.innerHTML = Array.from({length: Math.min(6, page.length)}, () => '<div class="recipe-card skeleton-card" aria-hidden="true"><div class="skeleton-image"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>').join("");
    window.setTimeout(() => {
        if (version !== renderVersion) return;
        container.innerHTML = page
        .map(createRecipeCard)
        .join("");
        container.setAttribute("aria-busy", "false");
        attachImageFallback(container);
        animateCards(container);
    }, 140);

}

function displayShoppingList() {
    const items = document.getElementById("shoppingListItems");
    const entries = Object.entries(checkedIngredients).filter(([, checked]) => checked);
    items.innerHTML = entries.length ? entries.map(([key]) => {
        const [recipeId, ...ingredientParts] = key.split("::");
        const ingredient = ingredientParts.join("::");
        const recipe = recipes.find(item => String(item.id) === recipeId);
        return `<li><label><input type="checkbox" data-shopping-key="${escapeHTML(key)}" checked> ${escapeHTML(ingredient)} <small>(${escapeHTML(recipe?.name || "Recipe")})</small></label></li>`;
    }).join("") : '<li class="empty-shopping">Your shopping list is empty. Check ingredients in a recipe to add them.</li>';
}

function renderOnlineResults() {
    const section = document.getElementById("onlineResultsSection");
    const container = document.getElementById("onlineResults");
    section.hidden = onlineRecipes.length === 0;
    container.innerHTML = onlineRecipes.map(createRecipeCard).join("");
    attachImageFallback(container);
    animateCards(container);
}

function persistShoppingList() {
    localStorage.setItem("shoppingIngredients", JSON.stringify(checkedIngredients));
    displayShoppingList();
}

function renderRecipeOfDay() {
    const localRecipes = recipes.filter(recipe => !recipe.apiId);
    if (!localRecipes.length) { document.getElementById("dailyRecipe").innerHTML = '<p class="empty-message">Recipes are unavailable until the backend is running.</p>'; return; }
    const today = new Date();
    const dayIndex = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000) % localRecipes.length;
    const recipe = localRecipes[dayIndex];
    document.getElementById("dailyRecipe").innerHTML = createRecipeCard(recipe);
    attachImageFallback(document.getElementById("dailyRecipe"));
    animateCards(document.getElementById("dailyRecipe"));
}

function formatTemperature(text) {
    if (temperatureUnit === "F") return text.replace(/(\d+(?:\.\d+)?)°C/g, (_, value) => `${Math.round(Number(value) * 9 / 5 + 32)}°F`);
    return text.replace(/(\d+(?:\.\d+)?)°F/g, (_, value) => `${Math.round((Number(value) - 32) * 5 / 9)}°C`);
}

function renderRecentRecipes() {
    const recent = recentIds.map(id => recipes.find(recipe => String(recipe.id) === String(id)) || onlineRecipes.find(recipe => String(recipe.id) === String(id))).filter(Boolean).slice(0, 6);
    document.getElementById("recentRecipes").innerHTML = recent.length ? recent.map(createRecipeCard).join("") : '<p class="empty-message">Recipes you open will appear here.</p>';
    attachImageFallback(document.getElementById("recentRecipes"));
    animateCards(document.getElementById("recentRecipes"));
}

function renderMealPlanner() {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    document.getElementById("mealPlannerGrid").innerHTML = days.map(day => `<label>${day}<select data-plan-day="${day}"><option value="">Choose a recipe</option>${recipes.map(recipe => `<option value="${recipe.id}" ${Number(mealPlan[day]) === recipe.id ? "selected" : ""}>${escapeHTML(recipe.name)}</option>`).join("")}</select></label>`).join("");
}

function animateCards(container) {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add("is-visible"); observer.unobserve(entry.target); }
    }), { threshold: 0.08 });
    container.querySelectorAll(".recipe-card:not(.is-visible)").forEach(card => { card.classList.add("fade-card"); observer.observe(card); });
}

function startCookingMode(recipe) {
    cookingSteps = recipe.instructions.map(formatTemperature);
    currentCookingStep = 0;
    document.getElementById("cookingModeTitle").textContent = recipe.name;
    renderCookingStep();
    document.getElementById("cookingMode").hidden = false;
    document.getElementById("nextStep").focus();
}

function renderCookingStep() {
    document.getElementById("cookingStep").textContent = cookingSteps[currentCookingStep] || "All done! Enjoy your meal.";
    document.getElementById("stepCount").textContent = cookingSteps.length ? `${currentCookingStep + 1} / ${cookingSteps.length}` : "";
    document.getElementById("previousStep").disabled = currentCookingStep === 0;
    document.getElementById("nextStep").textContent = currentCookingStep >= cookingSteps.length - 1 ? "Finish" : "Next →";
}


// ==========================================
// 6. DISPLAY FAVORITES
// ==========================================

function displayFavorites() {

    const container = document.getElementById(
        "favoriteContainer"
    );

    const favoriteRecipes = recipes.filter(
        recipe => favorites.includes(recipe.id)
    );


    if (favoriteRecipes.length === 0) {

        container.innerHTML = `

            <p class="empty-message">
                No favorites yet!
                Add some delicious recipes ❤️
            </p>

        `;

        return;

    }


    container.innerHTML = favoriteRecipes
        .map(createRecipeCard)
        .join("");

    attachImageFallback(container);
    animateCards(container);

}

let timerInterval = null;
function stopTimer() {
    if (timerInterval) window.clearInterval(timerInterval);
    timerInterval = null;
}
function showToast(message) {
    let toast = document.getElementById("foodieToast");
    if (!toast) { toast = document.createElement("div"); toast.id = "foodieToast"; toast.className = "foodie-toast"; document.body.appendChild(toast); }
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toast.hideTimeout);
    toast.hideTimeout = window.setTimeout(() => toast.classList.remove("visible"), 2800);
}
function startTimer(minutes, recipeName) {
    stopTimer();
    const status = document.getElementById("timerStatus");
    let seconds = Math.max(1, minutes) * 60;
    const update = () => {
        if (!status) return;
        status.textContent = seconds > 0 ? `Timer: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : `Timer complete: ${recipeName}`;
        if (seconds-- <= 0) { stopTimer(); showToast(`${recipeName} timer is done`); }
    };
    update();
    timerInterval = window.setInterval(update, 1000);
}


// ==========================================
// 7. ADD OR REMOVE FAVORITES
// ==========================================

async function toggleFavorite(id) {
    try {
        const response = await fetch(`${API}/api/favorites/${id}`, { method: "POST" });
        if (!response.ok) throw new Error(`Favorites request failed (${response.status})`);
        favorites = (await response.json()).map(Number);
        displayRecipes();
        displayFavorites();
        document.getElementById("favoriteCount").textContent = `♥ ${favorites.length}`;
    } catch (error) {
        console.error("Could not update favorites:", error);
        showToast("Could not save favorite. Is the backend running?");
    }
}


// ==========================================
// 8. RECIPE DETAILS POPUP
// ==========================================

function openRecipeDetails(id) {

    const recipe = recipes.find(item => String(item.id) === String(id)) || onlineRecipes.find(item => String(item.id) === String(id));

    if (!recipe) return;
    const recipeModal = document.getElementById("recipeModal");
    if (!recipeModal.classList.contains("show")) previousFocus = document.activeElement;
    activeRecipeId = recipe.id;
    recentIds = [recipe.id, ...recentIds.filter(id => id !== recipe.id)].slice(0, 8);
    localStorage.setItem("recentRecipes", JSON.stringify(recentIds));
    renderRecentRecipes();


    const modal = document.getElementById(
        "recipeModal"
    );

    const details = document.getElementById(
        "modalDetails"
    );


    stopTimer();
    details.innerHTML = `

        <img
            src="${recipe.image}"
            alt="${escapeHTML(recipe.name)}"
        >

        <span class="category-label">
            ${escapeHTML(recipe.category)}
        </span>

        <h2>${escapeHTML(recipe.name)}</h2>

        <div class="recipe-meta">

            <span>${escapeHTML(recipe.time)}</span>

            <span class="rating">
                ★ ${escapeHTML(recipe.rating ?? "—")}
            </span>

        </div>

        <div class="modal-actions"><button type="button" onclick="window.print()">🖨 Print</button><button type="button" data-action="share">↗ Share</button>${recipe.minutes ? '<button type="button" data-action="timer">⏱ Start timer</button>' : ""}<button type="button" data-action="cook-mode">👨‍🍳 Cooking mode</button></div>
        <p id="timerStatus" class="timer-status" aria-live="polite"></p>
        <div class="user-rating" aria-label="Rate this recipe">Your rating: ${[1,2,3,4,5].map(star => `<button type="button" data-rating="${star}" aria-label="Rate ${star} stars" aria-pressed="${Number(userRatings[recipe.id]) === star}">${Number(userRatings[recipe.id]) >= star ? "★" : "☆"}</button>`).join("")}</div>
        <label class="plan-recipe-label">Add to meal plan <select data-action="plan-recipe"><option value="">Choose day</option>${["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map(day => `<option value="${day}">${day}</option>`).join("")}</select></label>
        <div class="ingredients-heading"><h3>🥗 Ingredients (add to shopping list)</h3><button type="button" class="add-ingredients-btn" data-action="add-all-ingredients">Add all</button></div>

        <ul>

            ${recipe.ingredients.map(item => {
                const key = `${recipe.id}::${item}`;
                return `<li class="ingredient-check"><input type="checkbox" data-shopping-key="${escapeHTML(key)}" ${checkedIngredients[key] ? "checked" : ""}> <span>${escapeHTML(item)}</span></li>`;
            }
            ).join("")}

        </ul>

        <h3>👨‍🍳 Cooking Instructions</h3>

        <ol>

            ${recipe.instructions.map(step =>
                `<li>${escapeHTML(formatTemperature(step))}</li>`
            ).join("")}

        </ol>
        ${recipe.nutrition ? `<p class="nutrition-info">Approx. per serving: ${Number(recipe.nutrition.calories) || "—"} kcal · Protein ${Number(recipe.nutrition.protein) || "—"} g · Carbs ${Number(recipe.nutrition.carbs) || "—"} g</p>` : ""}
        ${recipe.youtube ? `<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(recipe.youtube)}" title="${escapeHTML(recipe.name)} cooking video" loading="lazy" allowfullscreen></iframe></div>` : ""}
        ${recipe.sourceUrl ? `<p><a href="${escapeHTML(recipe.sourceUrl)}" target="_blank" rel="noopener">Original recipe source</a></p>` : recipe.apiId ? `<p>Recipe data from TheMealDB.</p>` : ""}


    `;


    attachImageFallback(details);
    modal.setAttribute("aria-hidden", "false");
    details.querySelector('[data-action="share"]').addEventListener("click", async () => {
        const url = `${location.href.split("#")[0]}#recipe-${recipe.id}`;
        const shareData = { title: recipe.name, text: `Try ${recipe.name} on Foodie!`, url };
        if (navigator.share) await navigator.share(shareData); else { await navigator.clipboard.writeText(url); showToast("Recipe link copied"); }
    });
    details.querySelector('[data-action="timer"]')?.addEventListener("click", () => startTimer(recipe.minutes, recipe.name));
    details.querySelector('[data-action="cook-mode"]').addEventListener("click", () => startCookingMode(recipe));
    details.querySelectorAll("[data-rating]").forEach(button => button.addEventListener("click", () => {
        userRatings[recipe.id] = Number(button.dataset.rating);
        localStorage.setItem("recipeRatings", JSON.stringify(userRatings));
        details.querySelectorAll("[data-rating]").forEach(star => {
            const value = Number(star.dataset.rating);
            star.textContent = value <= userRatings[recipe.id] ? "★" : "☆";
            star.setAttribute("aria-pressed", String(value === userRatings[recipe.id]));
        });
        showToast("Rating saved");
    }));
    details.querySelector('[data-action="plan-recipe"]').addEventListener("change", event => {
        if (!event.target.value) return;
        mealPlan[event.target.value] = recipe.id;
        localStorage.setItem("mealPlan", JSON.stringify(mealPlan));
        renderMealPlanner();
        showToast(`${recipe.name} added to ${event.target.value}`);
    });

    details.querySelectorAll("[data-rating]").forEach(button => button.title = `${button.dataset.rating} stars`);

    modal.classList.add("show");
    closeButton.focus();

    document.body.style.overflow = "hidden";

}


// ==========================================
// 9. RECIPE CARD CLICK EVENTS
// ==========================================

function handleCardClick(event) {

    // Favorite button

    const button = event.target.closest(
        '[data-action="favorite"]'
    );

    if (button) {

        const id = Number(button.dataset.id);

        toggleFavorite(id);

        return;

    }


    // Recipe card

    const card = event.target.closest(
        ".recipe-card"
    );

    if (card) {

        const id = Number(card.dataset.id);

        openRecipeDetails(id);

    }

}


// Add click events

document.getElementById("recipeContainer")
    .addEventListener("click", handleCardClick);

document.getElementById("favoriteContainer")
    .addEventListener("click", handleCardClick);
document.getElementById("dailyRecipe").addEventListener("click", handleCardClick);
document.getElementById("recentRecipes").addEventListener("click", handleCardClick);
document.getElementById("onlineResults").addEventListener("click", handleCardClick);
["recipeContainer", "favoriteContainer", "dailyRecipe", "recentRecipes", "onlineResults"].forEach(id => {
    document.getElementById(id).addEventListener("keydown", event => {
        if ((event.key === "Enter" || event.key === " ") && !event.target.closest("button")) {
            const card = event.target.closest(".recipe-card");
            if (card && event.target === card) { event.preventDefault(); openRecipeDetails(Number(card.dataset.id)); }
        }
    });
});

document.getElementById("modalDetails").addEventListener("change", event => {
    const checkbox = event.target.closest("input[data-shopping-key]");
    if (!checkbox) return;
    checkedIngredients[checkbox.dataset.shoppingKey] = checkbox.checked;
    persistShoppingList();
});
document.getElementById("modalDetails").addEventListener("click", event => {
    if (!event.target.closest('[data-action="add-all-ingredients"]')) return;
    document.querySelectorAll('#modalDetails input[data-shopping-key]').forEach(input => {
        input.checked = true;
        checkedIngredients[input.dataset.shoppingKey] = true;
    });
    persistShoppingList();
    showToast("Ingredients added to your shopping list");
});
document.getElementById("shoppingListItems").addEventListener("change", event => {
    const checkbox = event.target.closest("input[data-shopping-key]");
    if (!checkbox) return;
    delete checkedIngredients[checkbox.dataset.shoppingKey];
    persistShoppingList();
    const modalCheckbox = [...document.querySelectorAll("#modalDetails input[data-shopping-key]")].find(input => input.dataset.shoppingKey === checkbox.dataset.shoppingKey);
    if (modalCheckbox) modalCheckbox.checked = false;
});
document.getElementById("clearShoppingList").addEventListener("click", () => {
    checkedIngredients = {};
    persistShoppingList();
    document.querySelectorAll("#modalDetails input[data-shopping-key]").forEach(input => { input.checked = false; });
});


// ==========================================
// 10. SEARCH RECIPES
// ==========================================

document.getElementById("searchInput")
    .addEventListener("input", () => { visibleRecipeCount = 8; displayRecipes(); });
document.getElementById("ingredientSearch").addEventListener("input", () => { visibleRecipeCount = 8; displayRecipes(); });
document.getElementById("sortSelect").addEventListener("change", () => { visibleRecipeCount = 8; displayRecipes(); });
document.getElementById("dietFilter").addEventListener("change", () => { visibleRecipeCount = 8; displayRecipes(); });
document.getElementById("clearFilters").addEventListener("click", () => {
    document.getElementById("searchInput").value = "";
    document.getElementById("ingredientSearch").value = "";
    document.getElementById("apiSearchForm").reset();
    document.getElementById("apiSearchStatus").textContent = "";
    onlineSearchRequest += 1;
    onlineRecipes = [];
    renderOnlineResults();
    document.getElementById("sortSelect").value = "default";
    document.getElementById("dietFilter").value = "All";
    document.getElementById("maxTime").value = "0";
    document.getElementById("maxTimeLabel").textContent = "Any";
    document.getElementById("pantryInput").value = "";
    currentCategory = "All";
    visibleRecipeCount = 8;
    document.querySelectorAll(".filter-btn").forEach(button => button.classList.toggle("active", button.dataset.category === "All"));
    displayRecipes();
    renderRecipeOfDay();
    renderMealPlanner();
});
document.getElementById("loadMore").addEventListener("click", () => { visibleRecipeCount += 8; displayRecipes(); });
document.getElementById("apiSearchForm").addEventListener("submit", async event => {
    event.preventDefault();
    const status = document.getElementById("apiSearchStatus");
    const query = new FormData(event.currentTarget).get("query").trim();
    const requestId = ++onlineSearchRequest;
    status.textContent = "Searching TheMealDB…";
    try {
        const response = await fetch(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(query)}`);
        if (!response.ok) throw new Error("Recipe search failed");
        const payload = await response.json();
        if (requestId !== onlineSearchRequest) return;
        const meals = payload.meals || [];
        const fresh = meals.map(meal => {
            const ingredients = [];
            for (let index = 1; index <= 20; index++) {
                const name = meal[`strIngredient${index}`]?.trim();
                const measure = meal[`strMeasure${index}`]?.trim();
                if (name) ingredients.push(`${measure ? `${measure} ` : ""}${name}`.trim());
            }
            const videoId = meal.strYoutube?.match(/(?:v=|youtu\.be\/)([\w-]{11})/)?.[1] || null;
            return {
                id: 2000000 + Number(meal.idMeal), apiId: meal.idMeal, name: meal.strMeal,
                category: meal.strArea || meal.strCategory || "Online", time: "Time not listed", minutes: 0,
                rating: "—", image: meal.strMealThumb, ingredients,
                instructions: (meal.strInstructions || "").split(/\r?\n/).map(step => step.trim()).filter(Boolean),
                vegetarian: !/chicken|beef|salmon|pork|fish|shrimp|prawn|lamb|sausage|bacon|ham/i.test(ingredients.join(" ")),
                difficulty: "Medium", tags: ["TheMealDB"], youtube: videoId,
                sourceUrl: meal.strSource || null
            };
        });
        onlineRecipes = fresh;
        renderOnlineResults();
        status.textContent = meals.length ? `${meals.length} recipes loaded from TheMealDB.` : "No online recipes found. Try another search.";
    } catch (error) {
        if (requestId === onlineSearchRequest) status.textContent = "Online search failed. Check your connection and try again.";
    }
});
document.getElementById("surpriseMe").addEventListener("click", () => openRecipeDetails(recipes[Math.floor(Math.random() * recipes.length)].id));
document.getElementById("maxTime").addEventListener("input", event => {
    const value = Number(event.target.value);
    document.getElementById("maxTimeLabel").textContent = value ? `under ${value} min` : "Any";
    visibleRecipeCount = 8;
    displayRecipes();
});
document.getElementById("pantryInput").addEventListener("input", () => { visibleRecipeCount = 8; displayRecipes(); });
document.getElementById("exitCookingMode").addEventListener("click", () => { document.getElementById("cookingMode").hidden = true; });
document.getElementById("previousStep").addEventListener("click", () => { currentCookingStep = Math.max(0, currentCookingStep - 1); renderCookingStep(); });
document.getElementById("nextStep").addEventListener("click", () => {
    if (currentCookingStep >= cookingSteps.length - 1) { document.getElementById("cookingMode").hidden = true; showToast("Enjoy your meal!"); }
    else { currentCookingStep += 1; renderCookingStep(); }
});
document.getElementById("mealPlannerGrid").addEventListener("change", event => {
    const day = event.target.dataset.planDay;
    if (!day) return;
    if (event.target.value) mealPlan[day] = Number(event.target.value); else delete mealPlan[day];
    localStorage.setItem("mealPlan", JSON.stringify(mealPlan));
});
document.getElementById("contactForm").addEventListener("submit", event => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Sending…";
    fetch(`${API}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: formData.get("name"),
            email: formData.get("email"),
            message: formData.get("message")
        })
    }).then(async response => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not send your message. Please try again.");
        window.location.href = "thankyou.html";
    }).catch(error => {
        showToast(error.message || "Could not send your message. Please try again.");
        submitButton.disabled = false;
        submitButton.textContent = "Send message";
    });
});
const languageSelect = document.getElementById("languageSelect");
const languageCodes = "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(" ");
const availableLanguages = ["en", "hi"];
const displayNames = code => {
    try { return new Intl.DisplayNames([code], { type: "language" }).of(code) || code; }
    catch (error) { return code; }
};
const availableGroup = document.createElement("optgroup");
availableGroup.label = "Translated interface";
availableLanguages.forEach(code => availableGroup.append(new Option(displayNames(code), code)));
const allLanguagesGroup = document.createElement("optgroup");
allLanguagesGroup.label = "Other languages";
languageCodes.filter(code => !availableLanguages.includes(code)).map(code => ({ code, name: displayNames(code) })).sort((a,b) => a.name.localeCompare(b.name)).forEach(({code,name}) => allLanguagesGroup.append(new Option(name, code)));
languageSelect.replaceChildren(availableGroup, allLanguagesGroup);

function applyLanguage(language) {
    const hindi = language === "hi";
    document.documentElement.lang = language;
    const labels = {
        home: hindi ? "होम" : "Home",
        recipes: hindi ? "रेसिपी" : "Recipes",
        favorites: hindi ? "पसंदीदा" : "Favorites",
        shopping: hindi ? "खरीदारी सूची" : "Shopping list",
        add: hindi ? "रेसिपी जोड़ें" : "Add recipe",
        plan: hindi ? "भोजन योजना" : "Meal plan",
        contact: hindi ? "संपर्क" : "Contact",
        things: hindi ? "मेरी पसंद" : "My Fav Things"
    };
    const setLinkText = (href, text) => { const link = document.querySelector(`a[href="${href}"]`); if (link?.firstChild) link.firstChild.textContent = text; };
    setLinkText("#home", labels.home);
    setLinkText("#recipes", labels.recipes);
    setLinkText("#favorites", `${labels.favorites} `);
    setLinkText("#shoppingList", labels.shopping);
    setLinkText("#addRecipe", labels.add);
    setLinkText("#mealPlanner", labels.plan);
    setLinkText("#contact", labels.contact);
    setLinkText("#things", labels.things);
    document.querySelector("#recipes > h2").textContent = hindi ? "रेसिपी देखें 🍽️" : "Explore The Recipes 🍽️";
    document.getElementById("dailyTitle").textContent = hindi ? "आज की रेसिपी" : "Recipe of the Day";
    document.getElementById("shoppingTitle").textContent = hindi ? "मेरी खरीदारी सूची" : "My Shopping List";
    document.getElementById("recentTitle").textContent = hindi ? "हाल ही में देखी गई" : "Recently viewed";
    document.getElementById("surpriseMe").textContent = hindi ? "🎲 कोई रेसिपी चुनें" : "🎲 Surprise me";
    document.getElementById("clearFilters").textContent = hindi ? "फ़िल्टर हटाएँ" : "Clear filters";
    document.getElementById("loadMore").textContent = hindi ? "और रेसिपी देखें" : "Load more";
    document.getElementById("clearShoppingList").textContent = hindi ? "खरीदारी सूची साफ़ करें" : "Clear shopping list";
    localStorage.setItem("foodie-language", language);
}
languageSelect.value = localStorage.getItem("foodie-language") || "en";
if (![...languageSelect.options].some(option => option.value === languageSelect.value)) languageSelect.value = "en";
applyLanguage(languageSelect.value);
languageSelect.addEventListener("change", event => applyLanguage(event.target.value));

document.getElementById("recipeForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const minutes = Number(data.get("minutes"));
    const recipe = {
        id: 0, personal: true, name: String(data.get("name")).trim(), category: String(data.get("category")),
        minutes, time: `${minutes} min`, rating: "5.0",
        image: "https://images.unsplash.com/photo-1498837167922-ddd27525d352?w=600",
        ingredients: String(data.get("ingredients")).split(",").map(value => value.trim()).filter(Boolean),
        instructions: String(data.get("instructions")).split(/\r?\n/).map(value => value.trim()).filter(Boolean),
        vegetarian: data.get("vegetarian") === "on", difficulty: minutes >= 60 ? "Hard" : minutes > 35 ? "Medium" : "Easy",
        nutrition: data.get("calories") || data.get("protein") || data.get("carbs") ? { calories: data.get("calories"), protein: data.get("protein"), carbs: data.get("carbs") } : null,
        tags: [minutes <= 30 ? "Quick ⚡" : null, data.get("vegetarian") === "on" ? "Healthy 🥗" : null].filter(Boolean)
    };
    try {
        const response = await fetch(`${API}/api/recipes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(recipe) });
        if (!response.ok) {
            const message = await response.text();
            throw new Error(message || `Recipe request failed (${response.status})`);
        }
        await response.json();
        recipes = (await fetch(`${API}/api/recipes`).then(result => { if (!result.ok) throw new Error("Could not reload recipes"); return result.json(); })).map(normalizeRecipe);
        form.reset();
        visibleRecipeCount = recipes.length;
        document.getElementById("sortSelect").value = "default";
        displayRecipes();
        renderRecipeOfDay();
        renderMealPlanner();
        showToast("Recipe saved");
    } catch (error) {
        console.error("Could not save recipe:", error);
        showToast("Could not save recipe. Check the backend and required fields.");
    }
});
document.getElementById("themeToggle").addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem("foodie-dark", document.body.classList.contains("dark") ? "1" : "0");
});
if (localStorage.getItem("foodie-dark") === "1") document.body.classList.add("dark");
document.getElementById("backToTop").addEventListener("click", () => window.scrollTo({top:0,behavior:"smooth"}));
window.addEventListener("scroll", () => document.getElementById("backToTop").classList.toggle("visible", window.scrollY > 400));


// ==========================================
// 11. CATEGORY FILTERS
// ==========================================

document.querySelectorAll(".filter-btn")
    .forEach(button => {

        button.addEventListener("click", () => {

            const activeButton = document.querySelector(
                ".filter-btn.active"
            );

            if (activeButton) {
                activeButton.classList.remove("active");
            }

            button.classList.add("active");

            currentCategory = button.dataset.category;
            visibleRecipeCount = 8;

            displayRecipes();

        });

    });


// ==========================================
// 12. CLOSE RECIPE MODAL
// ==========================================

const modal = document.getElementById("recipeModal");

const closeButton = document.getElementById("closeModal");


function closeModal() {

    stopTimer();

    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");

    document.body.style.overflow = "";
    if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();

}


// Close button

closeButton.addEventListener("click", closeModal);


// Click outside popup

modal.addEventListener("click", event => {

    if (event.target === modal) {

        closeModal();

    }

});

modal.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;
    const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});


// Press Escape key

document.addEventListener("keydown", event => {

    if (event.key === "Escape") {

        closeModal();

    }

});


// ==========================================
// 13. INITIAL WEBSITE DISPLAY
// ==========================================

window.addEventListener("hashchange", () => {
    if (/^#recipe-\d+$/.test(location.hash)) openRecipeDetails(Number(location.hash.replace("#recipe-", "")));
});

async function init() {
    try {
        const [recipeResponse, favoriteResponse] = await Promise.all([fetch(`${API}/api/recipes`), fetch(`${API}/api/favorites`)]);
        if (!recipeResponse.ok || !favoriteResponse.ok) {
            const failedResponse = !recipeResponse.ok ? recipeResponse : favoriteResponse;
            throw new Error(`Recipe server returned HTTP ${failedResponse.status}`);
        }
        const [recipeData, favoriteData] = await Promise.all([recipeResponse.json(), favoriteResponse.json()]);
        if (!Array.isArray(recipeData) || !Array.isArray(favoriteData)) throw new Error("Backend returned an unexpected data format");
        let loadedRecipes = recipeData;
        if (localStorage.getItem("foodie-personal-migration") !== "1") {
            try {
                const savedPersonal = JSON.parse(localStorage.getItem("personalRecipes") || "[]");
                if (Array.isArray(savedPersonal)) {
                    const existingNames = new Set(loadedRecipes.map(recipe => String(recipe.name).toLowerCase()));
                    for (const recipe of savedPersonal) {
                        if (existingNames.has(String(recipe.name).toLowerCase())) continue;
                        const response = await fetch(`${API}/api/recipes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(recipe) });
                        if (!response.ok) throw new Error("Could not migrate a saved personal recipe");
                        existingNames.add(String(recipe.name).toLowerCase());
                    }
                    loadedRecipes = await fetch(`${API}/api/recipes`).then(response => { if (!response.ok) throw new Error("Could not reload migrated recipes"); return response.json(); });
                }
                localStorage.setItem("foodie-personal-migration", "1");
            } catch (migrationError) {
                console.warn("Personal recipe migration will retry later:", migrationError);
            }
        }
        recipes = loadedRecipes.map(normalizeRecipe);
        favorites = favoriteData.map(Number);
    } catch (error) {
        console.error("Could not load data:", error);
        const message = error instanceof TypeError
            ? "Could not reach the online recipe server. Check the Render service URL, deployment, and CORS settings."
            : `Could not load recipes. ${error.message || "Check the online recipe server and refresh."}`;
        showToast(message);
    }
    displayRecipes();
    displayFavorites();
    displayShoppingList();
    renderRecipeOfDay();
    renderRecentRecipes();
    renderMealPlanner();
    document.getElementById("favoriteCount").textContent = `♥ ${favorites.length}`;
    if (/^#recipe-\d+$/.test(location.hash)) openRecipeDetails(Number(location.hash.replace("#recipe-", "")));
}

init();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("service-worker.js").catch(() => {});


// ==========================================
// END OF FOODIE WEBSITE
// ==========================================
