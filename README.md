# AI Usage Dashboard

See how much you use your AI coding tools, what that usage would cost at API prices, and how it compares with what you pay. Everything runs on your computer: no account to connect, no server.

- **Usage and costs** of Claude Code, Antigravity, Codex, Gemini CLI and the other tools that ccusage recognizes, by day, hour and model.
- **Claude Code in detail:** projects, sessions, context, cache and subagents.
- **Plans and payments** in 30 currencies, with renewal dates and links to the official pages with your limits.
- **Your history stays:** the dashboard keeps your past usage even after the tools delete their old logs.
- **Your way:** light or dark theme, custom colors and six languages (English, Italian, French, Spanish, Chinese and Russian).

Press **Update** on the page whenever you want fresh data.

![Home page with sample data](images/home.png)

*The images use made-up data.*

## What it shows

- **Home:** period total, comparison with the previous period, daily chart, projects and models. Click a bar to see the hours of that day.
- **Sessions:** chats ranked by cost, with active time, average context and subagents. Click one to see how its context grew, request by request.
- **Hours:** a map of your usage by weekday and hour.
- **Efficiency:** cache use, average context per request and subagents.
- **Budget:** usage this month, your plans (price in your currency, renewal date and a link to the official page with your limits), other AI payments (monthly, yearly or one-off), value compared with what you pay, a month-by-month comparison and a daily limit. You type in plans and payments yourself: the dashboard does not sign in to any account.

Home and Sessions can be exported to CSV, ready for Excel.

The cost of pauses, the savings with `/compact`, the 5-hour windows and the end-of-month forecast are estimates, so they have their own sections.

![Sessions page with sample data](images/sessions.png)

![A session with sample data](images/session.png)

## Requirements

- Windows, Mac or Linux
- [Node.js](https://nodejs.org) LTS

## How to use it

1. Download the project with **Code → Download ZIP** and extract the whole folder.
2. On Windows, double-click `AI Usage Dashboard.cmd`. On Mac, double-click `AI Usage Dashboard.command`. On Linux, run `sh "AI Usage Dashboard.command"` in the folder.

If macOS blocks the file, allow it in **System Settings → Privacy & Security**.

The first run needs an internet connection to download ccusage. To update the data later, press **Update** on the page and confirm if the browser asks to open a program. The script runs without a window and closes when it has finished. In **Budget → Settings** you can also have the page update when it opens. On a Mac the button is not available: open the `.command` file again.

For this button, the file you open registers the `ai-usage-dashboard:` link for your user. If you move the folder, open the file again. To remove the link, run `reg delete HKCU\Software\Classes\ai-usage-dashboard /f` on Windows, or delete `~/.local/share/applications/ai-usage-dashboard.desktop` on Linux.

## History and backup

Every update adds your usage to `app/history.json`, so it stays there when the logs are deleted. A copy from the previous days is in `app/history.backup.json`.

To install a new version, extract it over the old folder, or copy `app/history.json` to the new one. To start over, delete both history files.

Plans, payments, limit, language and colors are saved in the browser instead: **Budget → Settings backup** exports them to a file and imports them back.

## Language

The dashboard opens in English. Choose another language from the menu at the top right: your browser remembers it.

The texts are in `app/i18n.js`. To add a language, add it to `LANGS` and `LOCALES`, then add its translation at the end of every entry.

## Colors

The palette button at the top opens **Appearance**: choose the light or dark theme, the background, and the color of the bars and of each tool. Text adapts to the background, and a warning appears if a color is hard to see or too similar to another. Your browser remembers it.

## Privacy

Your usage stays on your computer. The script only goes online to download [ccusage](https://github.com/ryoppippi/ccusage), the model prices from [LiteLLM](https://github.com/BerriAI/litellm) and the exchange rates of the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), and it turns off ccusage telemetry.

`app/data.js` and the `app/history` files contain costs, project names and chat titles. Git ignores them: do not share them.

## Settings file (optional)

Copy `app/settings.example.json` to `app/settings.json` and edit it:

- `language`: the language used until you choose one from the menu (`en`, `it`, `fr`, `es`, `zh`, `ru`).
- `groups`: shows several folders as one project. The name to show is on the left, the text to look for in the folder name is on the right.

## Limits

- Costs are estimates at API prices, not what a subscription costs you.
- The history starts from the logs still on the computer at the first update. By default, Claude Code deletes logs older than 30 days, so update at least once a month.
- The 5-hour windows only include Claude Code on this computer, so they can differ from the official page.
- Chats in the browser are not included.
- The Mac launcher and the Update button on Linux have not been tried on a real desktop yet.
- Other tools appear if ccusage recognizes them. Antigravity has been tested with real usage, Gemini CLI only with a sample log. Claude Code, Codex, Antigravity and Gemini CLI have their own name and color; the rest are grouped as "Other tools".

## License

[MIT](LICENSE). Daily data and costs come from ccusage, an independent project. This project is not affiliated with Anthropic.
