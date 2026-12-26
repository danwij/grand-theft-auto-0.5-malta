# docker build -t car-game .
# docker run --rm -p 8080:80 car-game
FROM nginx:stable-alpine

# The map is over 4 MB, compressing it makes the first load a lot faster
RUN printf 'gzip on;\ngzip_types text/css text/javascript application/javascript;\n' > /etc/nginx/conf.d/gzip.conf

COPY index.html style.css game.js malta-map.js /usr/share/nginx/html/
