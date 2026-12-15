// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — plate ideas. Ready meals that need no energy numbers: a
// fixed list of ordinary, balanced meals (a protein food, a starch, a fruit or
// vegetable and a little fat; rule J3's plate model) at everyday adult serving
// sizes. They fill empty meals on Today when the coach cannot size a pick to
// targets: the health check not yet answered, numbers switched off (ED-safe
// mode, rule S9), or no targets set.
//
// Each idea names its exact foods and a household amount ("1 1/2 cups cooked
// whole-wheat spaghetti", "4 oz baked salmon fillet"). S9 hides energy and
// macro figures, not serving sizes, so amounts in cups, ounces, slices and
// pieces are shown in every mode. No calorie, macro or "light/lean" wording.
//
// Every slot of a plate lists like-for-like swaps in order of preference
// (2% milk → unsweetened almond milk; whole-wheat toast → gluten-free toast →
// corn tortillas). A slot takes its first food that passes the person's food
// rules, so "no dairy" or "no gluten" changes a plate instead of removing it.
// A plate is left out only when a required slot has no allowed food.
//
// Today picks one plate per meal for the whole day at once (dayPlates): no
// plate, and where possible no main food, is used twice in a day; the order
// is reshuffled every day from the date; and a meal avoids the plate it had
// the day before when it can (yesterday's ideas go to the back of the list). The list is never ranked or filtered by energy,
// so "Another idea" can never walk toward a smaller plate. Pure data and pure
// functions.
//
// Rules: J3 (plate model), S9 (ED-safe mode: a meal diary without energy
// numbers and a regular-eating prompt), S20 (foods only, no supplements). See
// docs/portion-daily/SCIENCE.md.

import { checkFood } from './rules.js';
import { mealKind } from './planner.js';

// One food choice: [exact food name in the generic food table, grams logged,
// words shown with the household amount, short name for the plate's title or
// null to leave it out of the title, and words the food is made with that its
// name does not say ("wheat flour" for a bagel), so food rules catch them].
// Grams are the household amount's weight (USDA portion weights where the
// table has one). A short name that starts with "with " joins the one before it
// ("Breakfast burrito with eggs").
// tests/portion-daily/plates.test.mjs checks that every name is in the table.
const c = (name, grams, words, short = null, also = '') => [name, grams, words, short, also];
const optional = (...choices) => ({ optional: true, choices });

// Like-for-like swaps used by many plates.
const GF_BREAD = 'Bread, gluten-free, white, made with rice flour, corn starch, and/or tapioca';
const TOAST2 = [c('Whole-wheat bread', 56, '2 slices whole-wheat toast', 'whole-wheat toast'), c(GF_BREAD, 56, '2 slices gluten-free toast', 'gluten-free toast'), c('Corn tortilla', 52, '2 warm corn tortillas', 'corn tortillas')];
const BREAD1 = [c('Whole-wheat bread', 28, '1 slice whole-wheat bread', 'whole-wheat bread'), c(GF_BREAD, 28, '1 slice gluten-free bread', 'gluten-free bread'), c('Brown rice, cooked', 98, '1/2 cup cooked brown rice', 'brown rice')];
const SANDWICH_BREAD = [c('Whole-wheat bread', 56, '2 slices whole-wheat bread'), c(GF_BREAD, 56, '2 slices gluten-free bread'), c('Corn tortilla', 52, '2 corn tortillas, as a wrap')];
const SNACK_BREAD1 = optional(c('Whole-wheat bread', 28, '1 slice whole-wheat toast'), c(GF_BREAD, 28, '1 slice gluten-free toast'));
const MILK1 = [c('Milk, 2%', 244, '1 cup 2% milk', 'milk'), c('Beverages, almond milk, unsweetened, shelf stable', 240, '1 cup unsweetened almond milk', 'almond milk')];
const MILK_IN_OATS = [c('Milk, 2%', 244, '1 cup 2% milk, cooked in with the oats'), c('Beverages, almond milk, unsweetened, shelf stable', 240, '1 cup unsweetened almond milk, cooked in with the oats')];
const BUTTER1 = [c('Butter', 5, '1 tsp butter'), c('Olive oil', 4.5, '1 tsp olive oil')];
const OIL2 = [c('Olive oil', 9, '2 tsp olive oil for cooking')];
const NUTBUTTER1 = [c('Peanut butter', 16, '1 tbsp peanut butter', 'peanut butter'), c('Nuts, almond butter, plain, without salt added', 16, '1 tbsp almond butter', 'almond butter'), c('Seeds, sunflower seed butter, without salt', 16, '1 tbsp sunflower seed butter', 'sunflower seed butter')];
const NUTBUTTER2 = [c('Peanut butter', 32, '2 tbsp peanut butter', 'peanut butter'), c('Nuts, almond butter, plain, without salt added', 32, '2 tbsp almond butter', 'almond butter'), c('Seeds, sunflower seed butter, without salt', 32, '2 tbsp sunflower seed butter', 'sunflower seed butter')];
const NUTS1 = [c('Almonds', 28, '1 oz almonds (about 23)', 'almonds'), c('Walnuts', 28, '1 oz walnuts (about 14 halves)', 'walnuts'), c('Seeds, sunflower seed kernels, dry roasted, without salt', 28, '1 oz sunflower seeds (1/4 cup)', 'sunflower seeds')];
const EGGS2 = [c('Egg, whole', 100, '2 large eggs, scrambled', 'scrambled eggs'), c('Tofu, firm', 126, '1/2 cup firm tofu, crumbled and scrambled', 'tofu scramble')];
const EGGS2_FRIED = [c('Egg, whole', 100, '2 large eggs, fried or over easy', 'fried eggs'), c('Tofu, firm', 126, '1/2 cup firm tofu, sliced and pan-seared', 'seared tofu')];
const CHEESE1 = [c('Cheddar cheese', 28, '1 oz cheddar (1 slice or 1/4 cup shredded)', 'cheddar'), c('Avocado', 50, '1/4 avocado, sliced', 'avocado')];
const AVOCADO = [c('Avocado', 67, '1/3 avocado, sliced', 'avocado')];
const SALSA = [c('Sauce, salsa, ready-to-serve', 65, '1/4 cup salsa', null, 'tomatoes onion')];
const CHICKEN4 = [c('Chicken breast, cooked', 113, '4 oz cooked chicken breast', 'chicken'), c('Tofu, firm', 252, '1 cup firm tofu, cubed and pan-seared', 'tofu'), c('Chickpeas, cooked', 164, '1 cup cooked chickpeas', 'chickpeas')];
const FISH4 = [c('Salmon, cooked', 113, '4 oz baked salmon fillet', 'salmon'), c('Chicken thigh, cooked', 113, '4 oz cooked chicken thigh', 'chicken thigh'), c('Tofu, firm', 252, '1 cup firm tofu, cubed and baked', 'baked tofu')];
const BROWN_RICE1 = [c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice'), c('Quinoa, cooked', 185, '1 cup cooked quinoa', 'quinoa')];
const FRUIT1 = [c('Orange', 131, '1 medium orange', 'an orange'), c('Apple', 182, '1 medium apple', 'an apple'), c('Banana', 118, '1 medium banana', 'a banana')];
const BERRIES1 = [c('Blueberries', 148, '1 cup blueberries', 'blueberries'), c('Raspberries', 123, '1 cup raspberries', 'raspberries'), c('Strawberries', 152, '1 cup sliced strawberries', 'strawberries')];
const SALAD2 = [c('Romaine lettuce', 94, '2 cups chopped romaine', 'a side salad'), c('Spinach', 60, '2 cups baby spinach', 'a spinach salad')];

export const PLATES = {
  breakfast: [
    { id: 'b-eggs-toast', title: 'Eggs on toast', slots: [EGGS2, TOAST2, BUTTER1, FRUIT1] },
    { id: 'b-oats-pb', title: 'Oatmeal with banana', slots: [[c('Oats, rolled, dry', 40, '1/2 cup rolled oats', 'oatmeal')], MILK_IN_OATS, [c('Banana', 118, '1 medium banana, sliced on top', 'banana')], NUTBUTTER1] },
    { id: 'b-yogurt-bowl', title: 'Yogurt bowl', slots: [[c('Greek yogurt, plain, whole milk', 170, '3/4 cup plain Greek yogurt', 'Greek yogurt'), c('Cottage cheese, 2%', 170, '3/4 cup cottage cheese', 'cottage cheese')], BERRIES1, NUTS1, optional(c('Honey', 7, '1 tsp honey'))] },
    { id: 'b-burrito', title: 'Breakfast burrito', slots: [[c('Flour tortilla', 49, '1 large (8-inch) flour tortilla', 'breakfast burrito', 'wheat flour'), c('Corn tortilla', 52, '2 corn tortillas', 'breakfast tacos')], [c('Egg, whole', 100, '2 large eggs, scrambled', 'with eggs'), c('Tofu, firm', 126, '1/2 cup firm tofu, crumbled and scrambled', 'with tofu')], [c('Black beans, cooked', 43, '1/4 cup black beans', 'black beans'), c('Beans, pinto, canned, drained solids', 43, '1/4 cup pinto beans', 'pinto beans')], CHEESE1, SALSA] },
    { id: 'b-bagel-pb', title: 'Bagel with nut butter', slots: [[c('Bagel, plain', 105, '1 plain bagel, toasted', 'a bagel', 'wheat flour'), c(GF_BREAD, 56, '2 slices gluten-free toast', 'gluten-free toast')], NUTBUTTER2, [c('Apple', 182, '1 medium apple', 'an apple'), c('Pear', 178, '1 medium pear', 'a pear')]] },
    { id: 'b-cottage-toast', title: 'Cottage cheese and toast', slots: [[c('Cottage cheese, 2%', 113, '1/2 cup cottage cheese', 'cottage cheese')], TOAST2, BUTTER1, [c('Strawberries', 152, '1 cup sliced strawberries', 'strawberries'), c('Melons, cantaloupe, raw', 160, '1 cup cantaloupe cubes', 'cantaloupe')]] },
    { id: 'b-pb-toast', title: 'Nut butter toast', slots: [TOAST2, NUTBUTTER2, [c('Banana', 118, '1 medium banana', 'a banana')], optional(...MILK1)] },
    { id: 'b-tofu-scramble', title: 'Tofu scramble', slots: [[c('Tofu, firm', 126, '1/2 cup firm tofu, crumbled and scrambled', 'tofu scramble')], [c('Spinach', 30, '1 cup baby spinach, wilted in', 'spinach'), c('Kale', 21, '1 cup chopped kale, wilted in', 'kale')], [c('Bell pepper, red', 75, '1/2 cup diced red bell pepper')], TOAST2, [c('Olive oil', 4.5, '1 tsp olive oil')], BERRIES1] },
    { id: 'b-lox-muffin', title: 'Smoked salmon English muffin', slots: [[c('English muffins, whole grain white', 66, '1 whole-grain English muffin, toasted', 'an English muffin', 'wheat flour'), c(GF_BREAD, 56, '2 slices gluten-free toast', 'gluten-free toast')], [c('Fish, salmon, chinook, smoked', 57, '2 oz smoked salmon', 'smoked salmon'), c('Egg, whole', 100, '2 large eggs, scrambled', 'scrambled eggs')], [c('Cream cheese', 15, '1 tbsp cream cheese'), c('Avocado', 50, '1/4 avocado, mashed')], [c('Cucumber', 52, '1/2 cup sliced cucumber', 'cucumber'), c('Tomato', 62, '1/2 sliced tomato', 'tomato')], [c('Orange', 131, '1 medium orange', 'an orange'), c('Kiwi', 138, '2 kiwis', 'kiwis')]] },
    { id: 'b-hash', title: 'Potato hash with eggs', slots: [[c('Potatoes, hash brown, frozen, plain, prepared, pan fried in canola oil', 150, '1 cup pan-fried hash browns', 'hash browns'), c('Sweet potato, baked', 114, '1 medium sweet potato, diced and roasted', 'sweet potato hash')], EGGS2_FRIED, [c('Spinach', 30, '1 cup baby spinach, sautéed', 'spinach'), c('Bell pepper, red', 75, '1/2 cup diced red bell pepper', 'peppers')], [c('Melons, cantaloupe, raw', 160, '1 cup cantaloupe cubes', 'cantaloupe'), c('Grapes', 151, '1 cup grapes', 'grapes')]] },
    { id: 'b-muffin-sandwich', title: 'Breakfast sandwich', slots: [[c('English muffins, whole grain white', 66, '1 whole-grain English muffin', 'English muffin sandwich', 'wheat flour'), c(GF_BREAD, 56, '2 slices gluten-free bread', 'breakfast sandwich')], [c('Egg, whole', 50, '1 large egg, fried', 'with egg'), c('Tofu, firm', 84, '1/3 cup firm tofu, sliced and seared', 'with seared tofu')], [c('Sausage, chicken or turkey, Italian style, lower sodium', 57, '2 oz chicken sausage patty', 'chicken sausage'), c('Canadian bacon, cooked, pan-fried', 47, '2 slices Canadian bacon', 'Canadian bacon'), c('Black beans, cooked', 43, '1/4 cup black beans, mashed', 'black beans')], CHEESE1, [c('Kiwi', 138, '2 kiwis', 'kiwis'), c('Orange', 131, '1 medium orange', 'an orange')]] },
    { id: 'b-rice-egg-bowl', title: 'Rice and egg bowl', slots: [[c('Brown rice, cooked', 146, '3/4 cup cooked brown rice', 'brown rice'), c('Quinoa, cooked', 139, '3/4 cup cooked quinoa', 'quinoa')], EGGS2_FRIED, [c('Spinach', 30, '1 cup baby spinach, wilted', 'spinach'), c('Kale', 21, '1 cup chopped kale, wilted', 'kale')], AVOCADO, SALSA] },
    { id: 'b-sweet-potato-beans', title: 'Sweet potato and black bean hash', slots: [[c('Sweet potato, baked', 114, '1 medium sweet potato, diced and roasted', 'sweet potato')], [c('Black beans, cooked', 86, '1/2 cup black beans', 'black beans'), c('Beans, pinto, canned, drained solids', 86, '1/2 cup pinto beans', 'pinto beans')], EGGS2_FRIED, [c('Olive oil', 4.5, '1 tsp olive oil')], SALSA] },
    { id: 'b-chia-oats', title: 'Overnight oats with chia', slots: [[c('Oats, rolled, dry', 40, '1/2 cup rolled oats, soaked overnight', 'overnight oats')], [c('Milk, 2%', 244, '1 cup 2% milk'), c('Beverages, almond milk, unsweetened, shelf stable', 240, '1 cup unsweetened almond milk')], [c('Chia seeds', 12, '1 tbsp chia seeds', 'with chia')], BERRIES1, optional(c('Walnuts', 14, '2 tbsp chopped walnuts'))] },
  ],
  main: [
    { id: 'm-chicken-rice', title: 'Chicken, rice and broccoli', slots: [CHICKEN4, [c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice'), c('White rice, cooked', 158, '1 cup cooked white rice', 'white rice')], [c('Broccoli', 137, '1 1/2 cups steamed broccoli', 'broccoli')], OIL2] },
    { id: 'm-salmon-potato', title: 'Salmon, baked potato and green beans', slots: [FISH4, [c('Potato, baked', 173, '1 medium baked potato', 'a baked potato'), c('Sweet potato, baked', 114, '1 medium baked sweet potato', 'a baked sweet potato')], [c('Green beans', 125, '1 cup green beans', 'green beans')], BUTTER1] },
    { id: 'm-spaghetti', title: 'Spaghetti with meat sauce', slots: [[c('Pasta, whole-wheat, cooked', 210, '1 1/2 cups cooked whole-wheat spaghetti', 'whole-wheat spaghetti', 'durum wheat'), c('Pasta, gluten-free, brown rice flour, cooked, Tinkyada', 210, '1 1/2 cups cooked brown-rice spaghetti', 'brown-rice spaghetti')], [c('Sauce, pasta, spaghetti/marinara, ready-to-serve', 132, '1/2 cup marinara sauce', null, 'tomatoes')], [c('Ground beef 85% lean, cooked', 85, '3 oz cooked ground beef, browned into the sauce', 'with beef marinara'), c('Ground turkey 93% lean, cooked', 85, '3 oz cooked ground turkey, browned into the sauce', 'with turkey marinara'), c('Lentils, cooked', 99, '1/2 cup cooked lentils, stirred into the sauce', 'with lentil marinara')], SALAD2, [c('Olive oil', 4.5, '1 tsp olive oil on the salad')], optional(c('Parmesan, grated', 5, '1 tbsp grated parmesan', null, 'cheese'))] },
    { id: 'm-turkey-sandwich', title: 'Turkey sandwich', slots: [[c('Turkey breast, low salt, prepackaged or deli, luncheon meat', 85, '3 oz sliced deli turkey', 'turkey sandwich'), c('Hummus', 60, '1/4 cup hummus', 'hummus sandwich', 'chickpeas tahini sesame')], SANDWICH_BREAD, CHEESE1, [c('Romaine lettuce', 24, '2 romaine leaves')], [c('Tomato', 41, '2 slices tomato'), c('Cucumber', 52, '1/2 cup sliced cucumber')], [c('Apple', 182, '1 medium apple', 'an apple'), c('Grapes', 151, '1 cup grapes', 'grapes')]] },
    { id: 'm-bean-bowl', title: 'Black bean and rice bowl', slots: [[c('Black beans, cooked', 129, '3/4 cup black beans', 'black beans'), c('Beans, pinto, canned, drained solids', 129, '3/4 cup pinto beans', 'pinto beans')], [c('Brown rice, cooked', 146, '3/4 cup cooked brown rice', 'brown rice'), c('Quinoa, cooked', 139, '3/4 cup cooked quinoa', 'quinoa')], AVOCADO, SALSA, [c('Romaine lettuce', 47, '1 cup shredded romaine')], optional(c('Cheddar cheese', 28, '1/4 cup shredded cheddar'))] },
    { id: 'm-tuna-sandwich', title: 'Tuna sandwich', slots: [[c('Tuna, canned in water', 142, '1 can (5 oz) tuna, drained', 'tuna sandwich'), c('Fish, Salmon, pink, canned, drained solids, without skin and bones', 113, '4 oz canned salmon, drained', 'salmon sandwich'), c('Chickpeas, cooked', 164, '1 cup chickpeas, mashed', 'smashed chickpea sandwich')], [c('Mayonnaise', 14, '1 tbsp mayonnaise'), c('Avocado', 50, '1/4 avocado, mashed')], SANDWICH_BREAD, [c('Carrots', 72, '1 large carrot, in sticks', 'carrot sticks'), c('Cucumber', 104, '1 cup cucumber slices', 'cucumber')], [c('Grapes', 151, '1 cup grapes', 'grapes'), c('Orange', 131, '1 medium orange', 'an orange')]] },
    { id: 'm-stir-fry', title: 'Stir-fry with brown rice', slots: [[c('Tofu, firm', 252, '1 cup firm tofu, cubed', 'tofu'), c('Chicken breast, cooked', 113, '4 oz chicken breast, sliced', 'chicken'), c('Shrimp, cooked', 113, '4 oz shrimp', 'shrimp')], BROWN_RICE1, [c('Bell pepper, red', 75, '1/2 cup sliced red bell pepper', 'peppers')], [c('Broccoli', 91, '1 cup broccoli florets', 'broccoli')], [c('Oil, sesame, salad or cooking', 9, '2 tsp sesame oil for cooking'), c('Olive oil', 9, '2 tsp oil for cooking')]] },
    { id: 'm-chicken-tacos', title: 'Chicken tacos', slots: [[c('Corn tortilla', 78, '3 corn tortillas')], [c('Chicken thigh, cooked', 85, '3 oz cooked chicken thigh, shredded', 'chicken tacos'), c('Ground turkey 93% lean, cooked', 85, '3 oz cooked ground turkey', 'turkey tacos'), c('Beans, pinto, canned, drained solids', 129, '3/4 cup pinto beans', 'pinto bean tacos')], [c('Black beans, cooked', 86, '1/2 cup black beans on the side', 'black beans')], CHEESE1, [c('Romaine lettuce', 47, '1 cup shredded lettuce')], SALSA] },
    { id: 'm-lentils', title: 'Lentils with bread and salad', slots: [[c('Lentils, cooked', 198, '1 cup cooked lentils, seasoned with garlic and cumin', 'lentils')], BREAD1, SALAD2, [c('Olive oil', 9, '2 tsp olive oil for the salad')], optional(c('Feta cheese', 28, '1 oz crumbled feta'))] },
    { id: 'm-shrimp-sweet-potato', title: 'Shrimp, sweet potato and green beans', slots: [[c('Shrimp, cooked', 113, '4 oz sautéed shrimp', 'shrimp'), c('Chicken breast, cooked', 113, '4 oz cooked chicken breast', 'chicken'), c('Chickpeas, cooked', 164, '1 cup roasted chickpeas', 'chickpeas')], [c('Sweet potato, baked', 114, '1 medium baked sweet potato', 'a sweet potato')], [c('Green beans', 125, '1 cup green beans', 'green beans'), c('Asparagus, cooked, boiled, drained', 180, '1 cup asparagus', 'asparagus')], BUTTER1] },
    { id: 'm-pork-potato', title: 'Pork tenderloin with potatoes', slots: [[c('Pork tenderloin, cooked', 113, '4 oz roasted pork tenderloin', 'pork tenderloin'), c('Chicken breast, cooked', 113, '4 oz roasted chicken breast', 'chicken'), c('Tofu, firm', 252, '1 cup firm tofu, cubed and roasted', 'tofu')], [c('Potato, baked', 173, '1 medium potato, cubed and roasted', 'roast potatoes'), c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice')], [c('Brussels sprouts, cooked, boiled, drained, without salt', 156, '1 cup Brussels sprouts', 'Brussels sprouts'), c('Broccoli', 91, '1 cup broccoli', 'broccoli')], OIL2, [c('Apple', 182, '1 medium apple', 'an apple')]] },
    { id: 'm-quinoa-bowl', title: 'Chickpea quinoa bowl', slots: [[c('Quinoa, cooked', 185, '1 cup cooked quinoa', 'quinoa'), c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice')], [c('Chickpeas, cooked', 123, '3/4 cup chickpeas', 'chickpeas')], [c('Cucumber', 52, '1/2 cup diced cucumber')], [c('Tomato', 123, '1 medium tomato, diced')], [c('Feta cheese', 28, '1 oz crumbled feta', 'feta'), c('Avocado', 50, '1/4 avocado, diced', 'avocado')], [c('Olive oil', 9, '2 tsp olive oil with lemon juice')]] },
    { id: 'm-chicken-pita', title: 'Chicken and hummus pita', slots: [[c('Bread, pita, whole-wheat', 64, '1 whole-wheat pita', 'pita'), c('Brown rice, cooked', 146, '3/4 cup cooked brown rice', 'rice bowl')], [c('Chicken breast, cooked', 85, '3 oz sliced cooked chicken breast', 'with chicken'), c('Chickpeas, cooked', 123, '3/4 cup chickpeas', 'with chickpeas')], [c('Hummus', 30, '2 tbsp hummus', 'hummus', 'chickpeas tahini sesame'), c('Avocado', 50, '1/4 avocado, mashed', 'avocado')], [c('Cucumber', 52, '1/2 cup sliced cucumber')], [c('Tomato', 62, '1/2 medium tomato, sliced')], [c('Grapes', 151, '1 cup grapes', 'grapes'), c('Orange', 131, '1 medium orange', 'an orange')]] },
    { id: 'm-salmon-quinoa', title: 'Salmon, quinoa and asparagus', slots: [FISH4, [c('Quinoa, cooked', 185, '1 cup cooked quinoa', 'quinoa'), c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice')], [c('Asparagus, cooked, boiled, drained', 180, '1 cup asparagus (about 12 spears)', 'asparagus'), c('Zucchini', 124, '1 cup sliced zucchini', 'zucchini')], OIL2] },
    { id: 'm-turkey-chili', title: 'Turkey and bean chili', slots: [[c('Ground turkey 93% lean, cooked', 85, '3 oz cooked ground turkey', 'turkey chili'), c('Ground beef 85% lean, cooked', 85, '3 oz cooked ground beef', 'beef chili'), c('Black beans, cooked', 86, '1/2 cup extra black beans', 'bean chili')], [c('Beans, kidney, all types, mature seeds, cooked, boiled, without salt', 89, '1/2 cup kidney beans')], [c('Tomato', 180, '1 cup diced tomatoes')], [c('Brown rice, cooked', 146, '3/4 cup cooked brown rice', 'rice'), c('Corn tortilla', 52, '2 warm corn tortillas', 'corn tortillas')], CHEESE1] },
    { id: 'm-soba', title: 'Soba noodles with edamame', slots: [[c('Noodles, japanese, soba, cooked', 171, '1 1/2 cups cooked soba noodles', 'soba noodles', 'buckwheat wheat flour'), c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'brown rice')], [c('Edamame', 78, '1/2 cup shelled edamame', 'edamame'), c('Chicken breast, cooked', 85, '3 oz cooked chicken breast, sliced', 'chicken')], [c('Carrots', 61, '1 medium carrot, shredded')], [c('Cucumber', 52, '1/2 cup sliced cucumber')], [c('Oil, sesame, salad or cooking', 9, '2 tsp sesame oil'), c('Olive oil', 9, '2 tsp oil')]] },
    { id: 'm-steak-potato', title: 'Steak, potato and broccoli', slots: [[c('Beef, flank, steak, separable lean and fat, trimmed to 0" fat, all grades, cooked, broiled', 113, '4 oz grilled flank steak', 'flank steak'), c('Chicken thigh, cooked', 113, '4 oz grilled chicken thigh', 'chicken thigh'), c('Tempeh', 113, '4 oz seared tempeh', 'tempeh')], [c('Potato, baked', 173, '1 medium baked potato', 'a baked potato'), c('Sweet potato, baked', 114, '1 medium baked sweet potato', 'a sweet potato')], [c('Broccoli', 137, '1 1/2 cups steamed broccoli', 'broccoli')], BUTTER1] },
    { id: 'm-cod-rice', title: 'Cod, rice and peas', slots: [[c('Cod, cooked', 113, '4 oz baked cod', 'cod'), c('Tilapia, cooked', 113, '4 oz baked tilapia', 'tilapia'), c('Chicken breast, cooked', 113, '4 oz cooked chicken breast', 'chicken')], [c('White rice, cooked', 158, '1 cup cooked white rice', 'rice'), c('Quinoa, cooked', 185, '1 cup cooked quinoa', 'quinoa')], [c('Green peas, cooked', 80, '1/2 cup green peas', 'peas')], [c('Carrots', 61, '1 medium carrot, sliced and steamed', 'carrots')], BUTTER1] },
    { id: 'm-fried-rice', title: 'Egg fried rice', slots: [[c('Brown rice, cooked', 195, '1 cup cooked brown rice', 'fried rice'), c('White rice, cooked', 158, '1 cup cooked white rice', 'fried rice')], [c('Egg, whole', 100, '2 large eggs, scrambled in', 'with egg'), c('Tofu, firm', 126, '1/2 cup firm tofu, crumbled in', 'with tofu')], [c('Green peas, cooked', 80, '1/2 cup green peas', 'peas')], [c('Carrots', 61, '1 medium carrot, diced', 'carrots')], OIL2, optional(c('Edamame', 78, '1/2 cup shelled edamame'))] },
  ],
  snack: [
    { id: 's-apple-pb', title: 'Apple and nut butter', slots: [[c('Apple', 182, '1 medium apple, sliced', 'an apple')], NUTBUTTER2] },
    { id: 's-yogurt-berries', title: 'Yogurt and berries', slots: [[c('Greek yogurt, plain, whole milk', 170, '3/4 cup plain Greek yogurt', 'Greek yogurt')], [c('Blueberries', 74, '1/2 cup blueberries', 'blueberries'), c('Raspberries', 62, '1/2 cup raspberries', 'raspberries')], optional(c('Honey', 7, '1 tsp honey'))] },
    { id: 's-hummus-veg', title: 'Hummus and vegetables', slots: [[c('Hummus', 60, '1/4 cup hummus', 'hummus', 'chickpeas tahini sesame')], [c('Carrots', 122, '2 medium carrots, in sticks', 'carrots'), c('Cucumber', 104, '1 cup cucumber slices', 'cucumber')], [c('Bread, pita, whole-wheat', 32, '1/2 whole-wheat pita', 'pita'), c('Rice crackers', 15, '6 rice crackers', 'rice crackers')]] },
    { id: 's-cheese-grapes', title: 'Cheese, crackers and grapes', slots: [[c('Cheddar cheese', 28, '1 oz cheddar (1 slice)', 'cheddar'), c('Hummus', 30, '2 tbsp hummus', 'hummus', 'chickpeas tahini sesame')], [c('Crackers, whole-wheat', 28, '6 whole-wheat crackers', 'crackers'), c('Rice crackers', 15, '6 rice crackers', 'rice crackers')], [c('Grapes', 151, '1 cup grapes', 'grapes')]] },
    { id: 's-banana-nuts', title: 'Banana and nuts', slots: [[c('Banana', 118, '1 medium banana', 'a banana')], NUTS1] },
    { id: 's-cottage-pear', title: 'Cottage cheese and pear', slots: [[c('Cottage cheese, 2%', 113, '1/2 cup cottage cheese', 'cottage cheese')], [c('Pear', 178, '1 medium pear, sliced', 'a pear'), c('Pineapple, raw, traditional varieties', 165, '1 cup pineapple chunks', 'pineapple')]] },
    { id: 's-eggs-orange', title: 'Hard-boiled eggs and an orange', slots: [[c('Egg, hard-boiled', 100, '2 hard-boiled eggs', 'hard-boiled eggs'), c('Edamame', 78, '1/2 cup shelled edamame', 'edamame')], [c('Orange', 131, '1 medium orange', 'an orange'), c('Clementines, raw', 148, '2 clementines', 'clementines')], SNACK_BREAD1] },
    { id: 's-edamame', title: 'Edamame and clementines', slots: [[c('Edamame', 155, '1 cup shelled edamame', 'edamame'), c('Chickpeas, cooked', 82, '1/2 cup roasted chickpeas', 'roasted chickpeas')], [c('Clementines, raw', 148, '2 clementines', 'clementines'), c('Kiwi', 138, '2 kiwis', 'kiwis')]] },
    { id: 's-popcorn', title: 'Popcorn and almonds', slots: [[c('Snacks, popcorn, air-popped (Unsalted)', 24, '3 cups air-popped popcorn', 'popcorn')], NUTS1, optional(c('Olive oil', 4.5, '1 tsp olive oil drizzled on'))] },
    { id: 's-raisins-walnuts', title: 'Milk, raisins and walnuts', slots: [MILK1, [c('Raisins', 40, '1/4 cup raisins', 'raisins')], [c('Walnuts', 28, '1 oz walnuts (about 14 halves)', 'walnuts'), c('Seeds, sunflower seed kernels, dry roasted, without salt', 28, '1 oz sunflower seeds (1/4 cup)', 'sunflower seeds')]] },
    { id: 's-rice-cakes', title: 'Rice cakes with nut butter', slots: [[c('Snacks, rice cakes, brown rice, plain, unsalted', 18, '2 brown rice cakes', 'rice cakes')], NUTBUTTER1, [c('Strawberries', 152, '1 cup sliced strawberries', 'strawberries'), c('Banana', 59, '1/2 banana, sliced', 'banana')]] },
    { id: 's-turkey-roll', title: 'Turkey roll-ups', slots: [[c('Turkey breast, low salt, prepackaged or deli, luncheon meat', 57, '2 oz sliced deli turkey, rolled up', 'turkey roll-ups'), c('Egg, hard-boiled', 100, '2 hard-boiled eggs', 'hard-boiled eggs'), c('Edamame', 78, '1/2 cup shelled edamame', 'edamame')], [c('Cucumber', 104, '1 cup cucumber slices', 'cucumber')], [c('Crackers, whole-wheat', 28, '6 whole-wheat crackers', 'crackers'), c('Rice crackers', 15, '6 rice crackers', 'rice crackers')]] },
  ],
};

/** Every food name the plates use (for loading and for the test). */
export function plateFoodNames() {
  const names = new Set();
  for (const list of Object.values(PLATES)) {
    for (const p of list) for (const slot of p.slots) for (const [name] of (slot.choices || slot)) names.add(name);
  }
  return [...names];
}

/** Which list a meal draws from: breakfast, a main meal or a snack. */
export function plateKind(mealName) {
  return mealKind(String(mealName || ''));
}

function joinTitle(parts) {
  const p = [];
  for (const part of new Set(parts.filter(Boolean))) {
    if (p.length && part.startsWith('with ')) p[p.length - 1] += ` ${part}`;
    else p.push(part);
  }
  if (!p.length) return '';
  p[0] = p[0].replace(/^(an?) /, '').replace(/^./, (ch) => ch.toUpperCase());
  if (p.length === 1) return p[0];
  return `${p.slice(0, -1).join(', ')} and ${p[p.length - 1]}`;
}

/**
 * One plate template with the person's food rules applied: each slot takes its
 * first allowed food. Returns { id, title, items: [[name, grams, words]], lead },
 * or null when a required slot has no allowed food.
 *   foodsByName: Map of name → food (from the generic table); a name missing from it is checked by name alone.
 */
export function resolvePlate(template, mealName, { rules = null, mealRules = null, foodsByName = null } = {}) {
  const allowed = ([name, , , , also]) => {
    const food = (foodsByName && foodsByName.get(name)) || { name, brand: '', ingredients: '', categories: '' };
    const checked = also ? { ...food, ingredients: `${food.ingredients || ''} ${also}`.trim() } : food;
    return !checkFood(checked, rules, mealName, mealRules).banned;
  };
  const items = [];
  const shorts = [];
  for (const slot of template.slots) {
    const choices = slot.choices || slot;
    const pick = choices.find(allowed);
    if (!pick) { if (slot.optional) continue; return null; }
    items.push([pick[0], pick[1], pick[2]]);
    shorts.push(pick[3]);
  }
  return { id: template.id, title: joinTitle(shorts) || template.title, items, lead: items[0][0] };
}

/** The plates that suit this meal and the user's food rules, in list order. */
export function platesFor(mealName, opts = {}) {
  const list = PLATES[plateKind(mealName)] || PLATES.main;
  const out = [];
  const titles = new Set();
  for (const t of list) {
    const p = resolvePlate(t, mealName, opts);
    // Two templates can end up as the same meal after swaps; show it once.
    if (p && !titles.has(p.title)) { titles.add(p.title); out.push(p); }
  }
  return out;
}

/**
 * One plate for a meal. `seed` picks it; the same seed and meal always give the same plate.
 * Returns null when every plate breaks a food rule.
 */
export function plateFor(mealName, seed = 0, opts = {}) {
  const list = platesFor(mealName, opts);
  if (!list.length) return null;
  const i = ((Math.floor(seed) % list.length) + list.length) % list.length;
  return list[i];
}

/** Whole days since 2026-01-01 for a YYYY-MM-DD key (any fixed epoch works). */
export function dayNumber(dayKey) {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  if (!y || !m || !d) return 0;
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 0, 1)) / 86400000);
}

// Small seeded shuffle (mulberry32 + Fisher–Yates) so each day gets its own order.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(list, seed) {
  const out = list.slice();
  const rnd = seeded(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const KIND_SALT = { breakfast: 101, main: 202, snack: 303 };

// The day's first picks, meal by meal, and each meal's list in its order for the day.
function pickDay(meals, day, opts, avoid) {
  const used = new Set();
  const leads = new Set();
  const picks = {};
  const orders = {};
  for (const meal of meals) {
    const kind = plateKind(meal);
    const list = shuffled(platesFor(meal, opts), day * 7919 + (KIND_SALT[kind] || 0));
    // Best first: not on another meal today, a different main food from the
    // day's other meals, then not one of yesterday's plates.
    const score = (p) => (used.has(p.title) ? 4 : 0) + (leads.has(p.lead) ? 2 : 0) + (avoid && avoid.has(p.title) ? 1 : 0);
    const ranked = list.map((p, i) => ({ p, i })).sort((x, y) => score(x.p) - score(y.p) || x.i - y.i).map((x) => x.p);
    orders[meal] = ranked;
    picks[meal] = ranked[0] || null;
    if (ranked[0]) { used.add(ranked[0].title); leads.add(ranked[0].lead); }
  }
  return { picks, orders };
}

/**
 * Plate ideas for every meal of one day, picked together.
 *   meals:  meal names in day order (Breakfast, Lunch, …)
 *   dayKey: YYYY-MM-DD
 *   opts:   { rules, mealRules, foodsByName }
 *   turns:  { [meal]: how many times "Another idea" was pressed }
 * Returns { [meal]: plate | null }. No plate repeats within the day while the
 * meal's list has another one; the order changes every day, and yesterday's
 * plates are only picked when nothing else is left. "Another idea" walks the
 * pressed meal's own list and skips what the other meals show, so pressing it
 * on lunch never changes dinner.
 */
export function dayPlates(meals, dayKey, opts = {}, turns = {}) {
  const day = dayNumber(dayKey);
  const yesterday = pickDay(meals, day - 1, opts, null).picks;
  const { picks, orders } = pickDay(meals, day, opts, new Set(Object.values(yesterday).filter(Boolean).map((p) => p.title)));
  const out = { ...picks };
  // "Another idea" on one meal walks that meal's list from its first pick,
  // skipping plates shown on the day's other meals, and never changes them.
  for (const meal of meals) {
    const turn = Math.max(0, Math.floor((turns && turns[meal]) || 0));
    if (!turn || !out[meal]) continue;
    const others = new Set(meals.filter((m) => m !== meal && out[m]).map((m) => out[m].title));
    const free = orders[meal].filter((p) => !others.has(p.title));
    const pool = free.length ? free : orders[meal];
    const start = Math.max(0, pool.findIndex((p) => p.title === picks[meal].title));
    out[meal] = pool[(start + turn) % pool.length];
  }
  return out;
}
