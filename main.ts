import {
  App,
  Editor,
  EditorPosition,
  EditorSuggest,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";

interface SlashMenuSettings {
  enableSlashMenu: boolean;
  enableSortableTables: boolean;
}

const DEFAULT_SETTINGS: SlashMenuSettings = {
  enableSlashMenu: true,
  enableSortableTables: true,
};

interface CursorPosition {
  line: number;
  ch: number;
}

interface SlashCommand {
  label: string;
  icon: string;
  search: string[];
  insert: (editor: Editor, cursor: CursorPosition) => void;
}

export default class SlashMenuPlugin extends Plugin {
  settings!: SlashMenuSettings;

  async onload() {
    await this.loadSettings();

    this.registerEditorSuggest(new SlashCommandSuggest(this.app, this));
    this.registerMarkdownPostProcessor((el) => {
      try {
        if (this.settings.enableSortableTables) {
          this.enhanceTables(el);
        }
      } catch (error) {
        console.error("Slash Menu post-processor failed", error);
      }
    });

    this.addSettingTab(new SlashMenuSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private getSlashCommands(): SlashCommand[] {
    return [
      {
        label: "Heading 1",
        icon: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
        search: ["h1", "heading 1", "title"],
        insert: (editor, cursor) => editor.replaceRange("# ", cursor),
      },
      {
        label: "Heading 2",
        icon: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
        search: ["h2", "heading 2"],
        insert: (editor, cursor) => editor.replaceRange("## ", cursor),
      },
      {
        label: "Quote",
        icon: '<path d="M17 5H3"/><path d="M21 12H8"/><path d="M21 19H8"/><path d="M3 12v7"/>',
        search: ["quote", "blockquote"],
        insert: (editor, cursor) => editor.replaceRange("> ", cursor),
      },
      {
        label: "Callout",
        icon: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
        search: ["callout", "note"],
        insert: (editor, cursor) => {
          editor.replaceRange("> [!note]\n> ", cursor);
          editor.setCursor({ line: cursor.line + 1, ch: 2 });
        },
      },
      {
        label: "Code Block",
        icon: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
        search: ["code", "code block", "snippet"],
        insert: (editor, cursor) => {
          editor.replaceRange("```\n\n```", cursor);
          editor.setCursor({ line: cursor.line + 1, ch: 0 });
        },
      },
      {
        label: "Task List",
        icon: '<path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>',
        search: ["task", "todo", "checkbox"],
        insert: (editor, cursor) => editor.replaceRange("- [ ] ", cursor),
      },
      {
        label: "Table",
        icon: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
        search: ["table", "grid"],
        insert: (editor, cursor) => {
          editor.replaceRange(
            "| Column 1 | Column 2 |\n| --- | --- |\n| Value | Value |",
            cursor,
          );
          editor.setCursor({ line: cursor.line + 2, ch: 2 });
        },
      },
    ];
  }

  insertSlashCommand(
    editor: Editor,
    start: EditorPosition,
    end: EditorPosition,
    command: SlashCommand,
  ) {
    editor.replaceRange("", start, end);
    command.insert(editor, start);
  }

  private enhanceTables(el: HTMLElement) {
    const tables = el.querySelectorAll("table");

    tables.forEach((tableNode) => {
      const table = tableNode as HTMLTableElement;
      if (table.dataset.smEnhanced === "true") return;

      table.dataset.smEnhanced = "true";
      table.classList.add("slash-menu-table");

      const headers = Array.from(table.querySelectorAll("thead th"));
      headers.forEach((header, index) => {
        header.classList.add("slash-menu-sortable");
        header.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.sortTable(table, index);
        });
      });
    });
  }

  private sortTable(table: HTMLTableElement, columnIndex: number) {
    const tbody = table.querySelector("tbody");
    if (!tbody) return;

    const rows = Array.from(tbody.querySelectorAll("tr"));
    const sameColumn = table.dataset.sortCol === String(columnIndex);
    const currentDir = sameColumn && table.dataset.sortDir === "asc" ? "asc" : "desc";
    const nextDir = currentDir === "asc" ? "desc" : "asc";

    table.dataset.sortDir = nextDir;
    table.dataset.sortCol = String(columnIndex);

    rows.sort((a, b) => {
      const aText = (a.children[columnIndex]?.textContent || "").trim();
      const bText = (b.children[columnIndex]?.textContent || "").trim();

      const aNum = Number(aText.replace(/[^0-9.-]/g, ""));
      const bNum = Number(bText.replace(/[^0-9.-]/g, ""));
      const aDate = Date.parse(aText);
      const bDate = Date.parse(bText);

      let result = 0;

      if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aText !== "" && bText !== "") {
        result = aNum - bNum;
      } else if (!Number.isNaN(aDate) && !Number.isNaN(bDate)) {
        result = aDate - bDate;
      } else {
        result = aText.localeCompare(bText, undefined, {
          numeric: true,
          sensitivity: "base",
        });
      }

      return nextDir === "asc" ? result : -result;
    });

    rows.forEach((row) => tbody.appendChild(row));
  }
}

class SlashCommandSuggest extends EditorSuggest<SlashCommand> {
  private plugin: SlashMenuPlugin;

  constructor(app: App, plugin: SlashMenuPlugin) {
    super(app);
    this.plugin = plugin;
    this.limit = 10;
  }

  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
  ): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.enableSlashMenu) return null;

    const line = editor.getLine(cursor.line);
    const beforeCursor = line.slice(0, cursor.ch);
    const match = beforeCursor.match(/\/([^\s]*)$/);
    if (!match) return null;

    return {
      start: { line: cursor.line, ch: cursor.ch - match[0].length },
      end: cursor,
      query: match[1].toLowerCase(),
    };
  }

  getSuggestions(context: EditorSuggestContext): SlashCommand[] {
    const query = context.query;
    const commands = this.plugin["getSlashCommands"]();
    if (!query) return commands;
    return commands.filter(
      (cmd) =>
        cmd.search.some((s) => s.includes(query)) ||
        cmd.label.toLowerCase().includes(query),
    );
  }

  renderSuggestion(command: SlashCommand, el: HTMLElement): void {
    el.addClass("slash-menu-slash-item");
    const icon = el.createSpan({ cls: "slash-menu-slash-icon" });
    icon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${command.icon}</svg>`;
    el.createSpan({ text: command.label });
  }

  selectSuggestion(
    command: SlashCommand,
    _evt: MouseEvent | KeyboardEvent,
  ): void {
    const { editor, start, end } = this.context!;
    this.plugin.insertSlashCommand(editor, start, end, command);
  }
}

class SlashMenuSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: SlashMenuPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Enable slash menu")
      .setDesc("Type / in the editor to insert blocks quickly.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableSlashMenu)
          .onChange(async (value) => {
            this.plugin.settings.enableSlashMenu = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Enable sortable tables")
      .setDesc("Click table headers in reading view to sort columns.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableSortableTables)
          .onChange(async (value) => {
            this.plugin.settings.enableSortableTables = value;
            await this.plugin.saveSettings();
          }),
      );
  }
}
