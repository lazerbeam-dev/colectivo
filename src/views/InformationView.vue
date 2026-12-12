<template>
    <div class="root">
        <div class="modal">
            <img src="../assets/x.svg" @click="$emit('close')" class="closeButton">
            <h3>{{ $t('information') }}</h3>
            <div class="info">
            <label>About Colectivos</label>
            <p>
                Colectivos are a popular, economical public transport system in Mexico.
                Most often they take the form of vans with stickers on them showing their destinations, but there are others.
                Colectivos have a friendly atmosphere and it is polite to say 'Buenos Dias/Tardes/Noches' when getting into the van.
            </p>
            </div>
            <div class="info">
            <label>About Las Rutas</label>
            <p>
                Las Rutas maps where Mexico's colectivos go, where to catch them, and roughly what they cost and how often they run.
                Every route, stop, fare and timetable we collect is free to look at, and the route data stays open on OpenStreetMap.
            </p>
            <p>
                Eventually the app will cost a one-time fee of around US$5, no subscription. That pays people on the ground to map routes.
                Add routes or fill in missing details and you earn the app for free.
            </p>
            </div>
            <div class="info">
            <label>Contact</label>
            <p>
                Know a route we're missing, or want to help map your town?
                Write to <a href="mailto:hola@lasrutas.app">hola@lasrutas.app</a>.
                <a href="/privacy/" target="_blank">{{ $t('privacy') }}</a>
            </p>
            </div>
        </div>
    </div>
</template>

<script>
export default {
    name: "InformationView"
}
</script>

<style>

</style>