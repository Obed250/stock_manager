# Existing Web Application – UI Redesign Specification

## 1. Project Objective

Redesign the existing web application to match the visual appearance, layout, and user experience of the supplied UI reference image.

The reference contains three main application screens:

1. Nutrition Dashboard
2. Daily Planner
3. User Profile

The goal is to translate this visual design into the existing application, not to build a new application from scratch.

**Important:** Preserve all existing application functionality, backend integrations, API connections, database structures, authentication, business logic, and existing features unless a specific UI change requires otherwise.

This is primarily a frontend redesign.

## 2. Design Direction

The overall design should follow a modern, minimalist, premium glassmorphism aesthetic.

The interface should feel:
- Clean and lightweight.
- Modern and elegant.
- Soft and visually balanced.
- Consistent across all application screens.
- Easy to navigate.
- Similar to a high-quality native mobile application.

### Visual characteristics

**Background**
- Use a light grey or off-white background.
- Introduce subtle, blurred decorative shapes using muted blue-grey tones.
- Avoid strong background patterns or distracting elements.

**Glassmorphism**
- Use translucent surfaces with backdrop blur.
- Cards should have subtle white backgrounds with transparency.
- Apply thin, low-opacity white borders.
- Use soft shadows to create depth.
- Avoid excessive blur that reduces readability.

**Color palette**
- Primary accent: Orange.
- Main background: Off-white / light grey.
- Card surfaces: Translucent white.
- Primary text: Near-black.
- Secondary text: Medium grey.
- Dividers and borders: Light grey.

Use orange primarily for selected navigation items, progress indicators, important actions, and active states.

**Typography**
- Use a clean modern sans-serif font.
- Maintain clear visual hierarchy.
- Use medium or semibold weights for headings.
- Use smaller, muted text for descriptions and secondary information.

**Shapes**
- Prefer rounded cards and pill-shaped buttons.
- Use consistent corner radii.
- Keep icons simple and minimal.
- Avoid unnecessary decorative elements.

## 3. Application Layout and Navigation

Implement a consistent navigation system across the application.

The reference uses a floating bottom navigation bar containing five destinations:

1. Home
2. Planner
3. AI Assistant
4. Explore
5. Profile

### Navigation behavior

- The navigation bar should remain consistently positioned across the main application screens.
- Use a floating, translucent, rounded container.
- Clearly highlight the currently selected destination using an orange circular background.
- Other navigation icons should remain dark and neutral.
- Add subtle transitions when changing destinations.

The navigation must connect to the existing application routes and functionality. Do not create duplicate pages or placeholder navigation if equivalent functionality already exists.

## 4. Screen Specifications

### A. Nutrition Dashboard

Redesign the existing nutrition or home dashboard to follow the first screen in the reference.

**Header**
- User profile image.
- Centered or appropriately aligned page title.
- Shopping basket or meal-related action with a notification badge, where supported by existing functionality.

**Date selector**
- Horizontal weekly date selector.
- Display abbreviated weekdays and dates.
- Highlight the selected day using a rounded translucent container.
- Allow horizontal scrolling on smaller screens if necessary.

**Meal categories**
Display meal categories as horizontally scrollable pill-shaped controls.

Examples:
- Breakfast
- Lunch
- Dinner
- Snacks

Selected categories should have an orange accent. Unselected categories should have neutral styling.

**Nutrition summary card**

Create a prominent nutrition card containing:
- Daily calorie consumption.
- Daily calorie target.
- Circular calorie progress indicator.
- Protein consumption and target.
- Carbohydrate consumption and target.
- Fat consumption and target.

Use horizontal progress indicators for macronutrients.

**Fasting card**

Display:
- Fasting status.
- Remaining fasting time.
- Circular progress indicator.
- Relevant fasting information.

**Food recommendation**

Where the existing application supports meal recommendations, display a food recommendation card with:
- Food image.
- Meal name.
- Preparation time.
- Calorie information.

The layout should support horizontally arranged cards or a responsive alternative.

### B. Daily Planner

Follow the second screen in the reference.

**Header**
- Page title: Plan Your Day.
- Calendar/list view toggle.
- Workout and Nutrition category controls.
- Auto-Plan action.

The Auto-Plan button should retain or connect to the application's existing planning functionality.

**Calendar**
- Display the selected date prominently.
- Provide previous and next navigation.
- Include a compact weekly calendar.
- Highlight the selected date.
- Display small activity indicators for scheduled events.

**Agenda**

Create a vertically arranged list of scheduled activities.

Each activity should appear inside a rounded translucent card.

Display:
- Activity icon.
- Activity name.
- Relevant description.
- Additional scheduling information where available.

Examples from the reference:
- Strength – Upper Body.
- Breakfast – Protein Oats with Berries.
- Lunch – Grilled Salmon Salad.

Include an Add action for creating new activities, connected to the existing functionality.

### C. User Profile

Follow the third screen in the reference.

**Profile header**
- User profile photograph.
- User name.
- Email address.
- Membership indicator where applicable.
- Edit Profile action.
- Add Device action, if supported.

**Premium subscription banner**

Create a visually prominent subscription card with:
- Crown or premium icon.
- Upgrade To Premium heading.
- Short description.
- Navigation indicator.

Use a subtle multicolor gradient with restrained orange, blue, and purple tones.

Connect the banner to the existing subscription or payment flow.

**Settings menu**

Use vertically arranged settings items with icons and right-facing arrows.

Examples:
- Preference
- Account
- Help & Feedback
- AI Companion

Preserve all existing settings and account functionality.

## 5. Reusable Component Architecture

Do not implement each screen as an isolated design.

Create reusable UI components that maintain consistent styling throughout the application.

Suggested components:

- AppLayout
- BottomNavigation
- GlassCard
- GlassButton
- PageHeader
- WeeklyDateSelector
- MealCategorySelector
- CircularProgress
- NutritionSummaryCard
- MacronutrientProgress
- FastingCard
- FoodRecommendationCard
- CalendarView
- AgendaItem
- ProfileHeader
- PremiumBanner
- SettingsMenuItem

Use the existing framework and project architecture. Do not introduce unnecessary dependencies or replace the current technology stack.

Centralize design tokens such as colors, spacing, border radii, typography, shadows, and blur values.

## 6. Responsive Design

Although the reference image shows three mobile interfaces, the redesign must work across different screen sizes.

**Mobile**
- Reproduce the reference layout as closely as possible.
- Use a single-column content layout.
- Keep the bottom navigation fixed or sticky.
- Ensure cards fit within the available viewport.
- Support scrolling without content being hidden behind navigation.

**Tablet**
- Adjust card widths and spacing.
- Use available horizontal space efficiently.
- Preserve the visual hierarchy.

**Desktop**
- Adapt the mobile-oriented design into a wider layout.
- Use appropriate content widths and responsive grids.
- Avoid simply stretching mobile cards across the entire screen.
- Keep navigation accessible and visually consistent.

The reference image should be treated as the primary visual target, especially for the mobile experience.

## 7. Functional Requirements

This is not a static mockup exercise.

All existing interactive functionality must continue working.

In particular:
- Navigation must work.
- Buttons must perform their intended actions.
- Date selection must work.
- Calendar navigation must work.
- Nutrition data must remain connected to its existing source.
- Progress indicators must display actual application data.
- Planner activities must remain functional.
- Profile editing must work.
- Subscription actions must remain connected.
- Existing forms, dialogs, and settings must retain their functionality.

Do not replace real application data with hardcoded values from the reference image.

The text, dates, calorie values, names, and activities shown in the reference are examples of visual content, not application data requirements.

## 8. Implementation Workflow

Follow this order:

1. Inspect the existing project structure, framework, routing, components, and styling system.
2. Identify the existing pages corresponding to the three reference screens.
3. Identify reusable components and existing functionality that must be preserved.
4. Establish a consistent design system based on the reference.
5. Implement the shared application layout and navigation.
6. Redesign the Nutrition Dashboard.
7. Redesign the Daily Planner.
8. Redesign the Profile screen.
9. Adapt the remaining existing pages to the same design language without removing their functionality.
10. Implement responsive behavior.
11. Test all existing interactions and application flows.
12. Compare the implementation against the supplied reference image and refine visual differences.

## 9. Quality Expectations

The final implementation should closely resemble the supplied reference.

Pay particular attention to:
- Spacing and alignment.
- Card proportions.
- Rounded corners.
- Glass transparency.
- Background blur.
- Typography hierarchy.
- Icon consistency.
- Navigation positioning.
- Orange accent usage.
- Responsive behavior.

Avoid generic dashboard templates, excessive gradients, unnecessary animations, and inconsistent card styles.

Do not sacrifice usability or readability to achieve the glass effect.

## 10. Final Acceptance Criteria

The redesign is complete when:

- The three primary screens visually match the reference design.
- All existing application functionality remains operational.
- The design system is consistent throughout the application.
- Components are reusable and maintainable.
- The application works on mobile, tablet, and desktop.
- No existing routes or important features have been accidentally removed.
- No unnecessary backend or database changes have been introduced.

**Final instruction:** Prioritize visual accuracy, functional preservation, clean component architecture, and maintainable implementation. Inspect the existing application before making changes. Do not assume how existing features work; understand and preserve their current behavior.
