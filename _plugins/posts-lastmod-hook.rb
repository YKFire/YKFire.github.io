# frozen_string_literal: true

# Use argument separation so spaces and shell characters in slugs are literal.
Jekyll::Hooks.register :posts, :post_init do |post|
  dates = IO.popen(["git", "log", "-2", "--format=%aI", "--", post.path], &:readlines)
  post.data["last_modified_at"] = dates.first.strip if dates.size > 1
end
