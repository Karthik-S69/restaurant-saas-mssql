
const { sql } = require("../config/sqlServer");

const UNIT_GROUPS = {
  g: { group: "weight", factor: 1 },
  gram: { group: "weight", factor: 1 },
  grams: { group: "weight", factor: 1 },
  gm: { group: "weight", factor: 1 },
  gms: { group: "weight", factor: 1 },
  kg: { group: "weight", factor: 1000 },
  kgs: { group: "weight", factor: 1000 },
  kilogram: { group: "weight", factor: 1000 },
  kilograms: { group: "weight", factor: 1000 },

  ml: { group: "volume", factor: 1 },
  millilitre: { group: "volume", factor: 1 },
  millilitres: { group: "volume", factor: 1 },
  milliliter: { group: "volume", factor: 1 },
  milliliters: { group: "volume", factor: 1 },
  l: { group: "volume", factor: 1000 },
  lt: { group: "volume", factor: 1000 },
  ltr: { group: "volume", factor: 1000 },
  ltrs: { group: "volume", factor: 1000 },
  litre: { group: "volume", factor: 1000 },
  litres: { group: "volume", factor: 1000 },
  liter: { group: "volume", factor: 1000 },
  liters: { group: "volume", factor: 1000 },

  piece: { group: "count", factor: 1 },
  pieces: { group: "count", factor: 1 },
  pc: { group: "count", factor: 1 },
  pcs: { group: "count", factor: 1 },
  each: { group: "count", factor: 1 },
};

function unitInfo(unit) {
  const key = String(unit || "").trim().toLowerCase();

  return UNIT_GROUPS[key] || {
    group: `custom:${key}`,
    factor: 1,
  };
}

function convertQuantity(quantity, fromUnit, toUnit) {
  const from = unitInfo(fromUnit);
  const to = unitInfo(toUnit);

  if (from.group !== to.group) {
    throw new Error(`Cannot convert ${fromUnit} to ${toUnit}`);
  }

  return Number(quantity) * from.factor / to.factor;
}

function roundQuantity(value) {
  return Math.round(
    (Number(value) + Number.EPSILON) * 1000
  ) / 1000;
}

async function getRequirements(
  connection,
  restaurantId,
  branchId,
  orderItems
) {
  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    return { requirements: [], missingRecipeItems: [] };
  }

  const validItems = orderItems.filter(item =>
    Number.isSafeInteger(Number(item.menu_item_id)) &&
    Number(item.menu_item_id) > 0 &&
    Number.isFinite(Number(item.quantity)) &&
    Number(item.quantity) > 0
  );

  if (!validItems.length) {
    return { requirements: [], missingRecipeItems: [] };
  }

  const menuItemIds = [
    ...new Set(validItems.map(item => Number(item.menu_item_id))),
  ];

  // mssql Transaction exposes request(); this request remains enlisted
  // in the caller's transaction.
  const request = connection.request();
  request.input("restaurantId", sql.BigInt, restaurantId);

  const placeholders = menuItemIds.map((id, index) => {
    const parameterName = `menuItem${index}`;
    request.input(parameterName, sql.BigInt, id);
    return `@${parameterName}`;
  });

  const recipesResult = await request.query(`
    SELECT
      ri.menu_item_id,
      ri.inventory_item_id,
      ri.quantity_required,
      ri.unit AS recipe_unit,
      ii.item_name,
      ii.unit AS inventory_unit,
      ii.is_active AS inventory_is_active
    FROM recipe_items ri
    LEFT JOIN inventory_items ii
      ON ii.id = ri.inventory_item_id
      AND ii.restaurant_id = ri.restaurant_id
    WHERE ri.restaurant_id = @restaurantId
      AND ri.menu_item_id IN (${placeholders.join(", ")})
    ORDER BY ri.inventory_item_id
  `);

  const recipes = recipesResult.recordset || [];
  const menuItemsWithRecipes = new Set(
    recipes.map(row => Number(row.menu_item_id))
  );

  const missingRecipeItems = validItems
    .filter(item => !menuItemsWithRecipes.has(Number(item.menu_item_id)))
    .map(item => ({
      menu_item_id: Number(item.menu_item_id),
      item_name: item.item_name || `Menu item ${item.menu_item_id}`,
    }));

  const invalidRecipe = recipes.find(row =>
    !row.inventory_item_id ||
    !row.item_name ||
    !row.inventory_unit ||
    Number(row.inventory_is_active) !== 1
  );

  if (invalidRecipe) {
    throw new Error(
      `Recipe inventory item "${invalidRecipe.item_name || invalidRecipe.inventory_item_id}" is missing or inactive.`
    );
  }

  const itemQuantities = new Map();
  for (const item of validItems) {
    const id = Number(item.menu_item_id);
    itemQuantities.set(
      id,
      (itemQuantities.get(id) || 0) + Number(item.quantity)
    );
  }

  const totals = new Map();
  for (const recipe of recipes) {
    const orderQuantity =
      itemQuantities.get(Number(recipe.menu_item_id)) || 0;

    if (orderQuantity <= 0) continue;

    const required = roundQuantity(
      convertQuantity(
        Number(recipe.quantity_required) * orderQuantity,
        recipe.recipe_unit,
        recipe.inventory_unit
      )
    );

    const id = Number(recipe.inventory_item_id);
    const current = totals.get(id) || {
      inventory_item_id: id,
      item_name: recipe.item_name,
      unit: recipe.inventory_unit,
      required_quantity: 0,
    };

    current.required_quantity = roundQuantity(
      current.required_quantity + required
    );
    totals.set(id, current);
  }

  return {
    requirements: [...totals.values()].sort(
      (a, b) => a.inventory_item_id - b.inventory_item_id
    ),
    missingRecipeItems,
  };
}

module.exports = {
  convertQuantity,
  roundQuantity,
  getRequirements,
};
