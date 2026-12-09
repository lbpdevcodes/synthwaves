# db/structure.sql lists the shadow tables SQLite creates for the tracks_search
# FTS5 table. Newer sqlite3 CLIs (3.54 on Arch, for one) run in defensive mode
# and refuse those CREATE TABLE lines with "object name reserved for internal
# use", which breaks db:prepare and db:test:prepare. Turning defensive mode off
# for the load restores the old behaviour; older CLIs accept the flag too.
ActiveRecord::Tasks::DatabaseTasks.structure_load_flags = {
  sqlite3: ["-cmd", ".dbconfig defensive off"]
}
