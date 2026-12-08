# Counts the SQL queries a block runs, so a spec can hold a list's cost flat as it grows.
module QueryCounting
  # Queries the block sends to the database. Cached reads and schema lookups don't count.
  def queries_during(&block)
    queries = 0
    counter = ->(*, payload) { queries += 1 unless payload[:cached] || payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    queries
  end
end

RSpec.configure do |config|
  config.include QueryCounting, type: :request
end
